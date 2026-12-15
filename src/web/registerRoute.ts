import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppSupabaseClient } from '../db/supabaseClient.js';
import type { PeruRegion, TrafficLight, UserStatus } from '../db/types.js';
import type { FamilyPlanService } from '../family/familyPlanService.js';
import type { WhatsAppProvider } from '../whatsapp/types.js';
import {
  hashPassword,
  setSessionCookie,
  signSessionToken,
  USER_SESSION_COOKIE,
} from './sessionAuth.js';

const ALLOWED_WEB_CONDITIONS = [
  'gastritis',
  'reflujo',
  'higado_graso',
  'calculos_vesicula',
  'sin_vesicula',
  'sin_apendice',
  'menopausia',
  'estres_cronico_insomnio',
  'hipertension',
  'diabetes_medicada',
  'enfermedad_renal',
  'embarazo_lactancia',
  'trasplante_inmunosupresores',
] as const;

const RED_CONDITIONS = new Set<string>([
  'trasplante_inmunosupresores',
  'enfermedad_renal',
  'embarazo_lactancia',
  'hipertension',
  'diabetes_medicada',
]);

const YELLOW_CONDITIONS = new Set<string>([
  'gastritis',
  'reflujo',
  'higado_graso',
  'calculos_vesicula',
  'sin_vesicula',
  'sin_apendice',
  'menopausia',
  'estres_cronico_insomnio',
]);

export const webRegistrationSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Ingresa tu nombre completo').max(80),
    phoneNumber: z.string().trim().min(7, 'Ingresa un número de WhatsApp válido').max(25),
    email: z.string().trim().email('Ingresa un correo electrónico válido').max(120),
    password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres').max(72),
    age: z.coerce.number().int().min(1).max(120),
    sex: z.enum(['M', 'F', 'OTRO']),
    country: z.string().trim().min(2, 'Selecciona tu país').max(60).default('Perú'),
    regionPeru: z.enum(['Costa', 'Sierra', 'Selva']).nullable().optional(),
    primaryGoal: z.string().trim().min(3).max(160),
    conditions: z.array(z.enum(ALLOWED_WEB_CONDITIONS)).default([]),
    medications: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    acceptedConsent: z.literal(true, {
      errorMap: () => ({
        message: 'Debes aceptar el consentimiento informado de privacidad.',
      }),
    }),
    inviteToken: z.string().trim().max(120).optional(),
  })
  .superRefine((val, ctx) => {
    const isPeru = val.country.trim().toLowerCase() === 'perú' || val.country.trim().toLowerCase() === 'peru';
    if (isPeru && !val.regionPeru) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['regionPeru'],
        message: 'Selecciona tu región del Perú (Costa, Sierra o Selva).',
      });
    }
  });

export type WebRegistrationPayload = z.infer<typeof webRegistrationSchema>;

export interface WebTrafficLightResult {
  trafficLight: TrafficLight;
  status: UserStatus;
  canProceedToWhatsApp: boolean;
  message: string;
}

/**
 * Normaliza números de Perú/WhatsApp al formato exacto que envía Meta Cloud API (ej. 51941523331).
 */
export function normalizeWhatsAppPhone(rawPhone: string): string | null {
  const digits = rawPhone.replace(/\D/g, '');
  if (/^9\d{8}$/.test(digits)) {
    return `51${digits}`;
  }
  if (/^519\d{8}$/.test(digits)) {
    return digits;
  }
  if (/^\d{10,15}$/.test(digits)) {
    return digits;
  }
  return null;
}

/**
 * Semáforo clínico inicial del formulario web (hardcoded en backend).
 */
export function evaluateWebTrafficLight(
  conditions: readonly string[],
  age: number
): WebTrafficLightResult {
  const hasRedCondition = conditions.some((c) => RED_CONDITIONS.has(c));

  if (hasRedCondition || age < 2) {
    return {
      trafficLight: 'ROJO',
      status: 'BLOQUEADO_ROJO',
      canProceedToWhatsApp: false,
      message:
        'Por las condiciones que marcaste (o edad), priorizamos tu seguridad: nuestro acompañamiento automatizado no puede activarse sin visto bueno previo de tu médico tratante o especialista.',
    };
  }

  const hasYellowCondition = conditions.some((c) => YELLOW_CONDITIONS.has(c));
  if (hasYellowCondition) {
    return {
      trafficLight: 'AMARILLO',
      status: 'LEAD',
      canProceedToWhatsApp: true,
      message:
        'Tu ficha inicial quedó registrada con candados de adaptación personalizados. Recuerda que nuestro acompañamiento es educativo y complementario a tu control médico. Ya puedes entrar a WhatsApp para tu diagnóstico rápido.',
    };
  }

  return {
    trafficLight: 'VERDE',
    status: 'LEAD',
    canProceedToWhatsApp: true,
    message:
      'Tu filtro inicial salió en verde y tu perfil ya está activo en nuestro sistema. Abre el chat de WhatsApp para completar tu diagnóstico rápido de 2 minutos.',
  };
}

export interface WebRegistrationPersistence {
  registerLeadOrBlocked(input: {
    phoneNumber: string;
    fullName: string;
    email: string;
    passwordHash: string;
    age: number;
    sex: 'M' | 'F' | 'OTRO';
    country: string;
    regionPeru: PeruRegion | null;
    primaryGoal: string;
    conditions: string[];
    medications: string[];
    trafficLight: TrafficLight;
    status: UserStatus;
  }): Promise<{
    userId?: string;
    alreadyActiveSubscriber: boolean;
    emailAlreadyInUse?: boolean;
    effectiveStatus: UserStatus;
    effectiveTrafficLight: TrafficLight;
  }>;
}

export class SupabaseWebRegistrationPersistence implements WebRegistrationPersistence {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async registerLeadOrBlocked(input: {
    phoneNumber: string;
    fullName: string;
    email: string;
    passwordHash: string;
    age: number;
    sex: 'M' | 'F' | 'OTRO';
    country: string;
    regionPeru: PeruRegion | null;
    primaryGoal: string;
    conditions: string[];
    medications: string[];
    trafficLight: TrafficLight;
    status: UserStatus;
  }): Promise<{
    userId?: string;
    alreadyActiveSubscriber: boolean;
    emailAlreadyInUse?: boolean;
    effectiveStatus: UserStatus;
    effectiveTrafficLight: TrafficLight;
  }> {
    const normalizedEmail = input.email.trim().toLowerCase();

    const [{ data: existing, error: findError }, { data: emailOwner, error: emailError }] =
      await Promise.all([
        this.supabase
          .from('users')
          .select('id, status, traffic_light')
          .eq('phone_number', input.phoneNumber)
          .maybeSingle(),
        this.supabase
          .from('users')
          .select('id, phone_number')
          .ilike('email', normalizedEmail)
          .maybeSingle(),
      ]);

    if (findError) {
      throw new Error(`Error consultando usuario existente: ${findError.message}`);
    }
    if (emailError) {
      throw new Error(`Error consultando correo existente: ${emailError.message}`);
    }

    if (emailOwner && (!existing || String(emailOwner.id) !== String(existing.id))) {
      return {
        alreadyActiveSubscriber: false,
        emailAlreadyInUse: true,
        effectiveStatus: input.status,
        effectiveTrafficLight: input.trafficLight,
      };
    }

    // No degradar usuarios ya suscritos activos si vuelven a llenar el formulario web
    if (
      existing &&
      ['ONBOARDING', 'ACTIVO_FASE_1', 'ACTIVO_FASE_2', 'ACTIVO_FASE_3'].includes(existing.status)
    ) {
      return {
        alreadyActiveSubscriber: true,
        effectiveStatus: existing.status as UserStatus,
        effectiveTrafficLight: existing.traffic_light as TrafficLight,
      };
    }

    let userId: string;
    if (existing) {
      const { data: updated, error: updateErr } = await this.supabase
        .from('users')
        .update({
          full_name: input.fullName,
          email: normalizedEmail,
          password_hash: input.passwordHash,
          status: input.status,
          traffic_light: input.trafficLight,
        })
        .eq('id', existing.id)
        .select('id')
        .single();

      if (updateErr) {
        throw new Error(`Error actualizando registro web de usuario: ${updateErr.message}`);
      }
      userId = String(updated.id);
    } else {
      const { data: created, error: insertErr } = await this.supabase
        .from('users')
        .insert({
          phone_number: input.phoneNumber,
          full_name: input.fullName,
          email: normalizedEmail,
          password_hash: input.passwordHash,
          status: input.status,
          traffic_light: input.trafficLight,
        })
        .select('id')
        .single();

      if (insertErr) {
        throw new Error(`Error creando registro web de usuario: ${insertErr.message}`);
      }
      userId = String(created.id);
    }

    const { error: profileErr } = await this.supabase
      .from('biological_profiles')
      .upsert(
        {
          user_id: userId,
          age: input.age,
          sex: input.sex,
          country: input.country,
          region_peru: input.regionPeru,
          baseline_conditions: Array.from(new Set(input.conditions)),
          medications: input.medications,
          current_goals: input.primaryGoal,
        },
        { onConflict: 'user_id' }
      );

    if (profileErr) {
      throw new Error(`Error guardando ficha biológica inicial: ${profileErr.message}`);
    }

    return {
      userId,
      alreadyActiveSubscriber: false,
      effectiveStatus: input.status,
      effectiveTrafficLight: input.trafficLight,
    };
  }
}

export interface WebRoutesOptions {
  webDir: string;
  persistence: WebRegistrationPersistence;
  whatsappBotNumber: string;
  planBasicoPriceLabel: string;
  planFamiliarPriceLabel: string;
  whatsappProvider?: Pick<WhatsAppProvider, 'sendTemplateMessage'>;
  welcomeTemplateName?: string;
  templateLanguageCode?: string;
  sessionSecret?: string;
  isProduction?: boolean;
  familyService?: FamilyPlanService;
}

async function sendStaticFile(
  reply: FastifyReply,
  filePath: string,
  contentType: string
): Promise<FastifyReply> {
  const content = await readFile(filePath, 'utf-8');
  return reply.code(200).type(contentType).send(content);
}

async function sendBinaryFile(
  reply: FastifyReply,
  filePath: string,
  contentType: string
): Promise<FastifyReply> {
  const buffer = await readFile(filePath);
  return reply
    .code(200)
    .header('Cache-Control', 'public, max-age=86400')
    .type(contentType)
    .send(buffer);
}

export function registerWebRoutes(app: FastifyInstance, options: WebRoutesOptions): void {
  const indexHtmlPath = path.join(options.webDir, 'index.html');
  const stylesCssPath = path.join(options.webDir, 'styles.css');
  const appJsPath = path.join(options.webDir, 'app.js');
  const logoPath = path.join(options.webDir, 'assets', 'logo-biovolt.jpg');

  app.get('/', async (_req, reply) => sendStaticFile(reply, indexHtmlPath, 'text/html; charset=utf-8'));
  app.get('/registro', async (_req, reply) =>
    sendStaticFile(reply, indexHtmlPath, 'text/html; charset=utf-8')
  );
  app.get('/styles.css', async (_req, reply) =>
    sendStaticFile(reply, stylesCssPath, 'text/css; charset=utf-8')
  );
  app.get('/app.js', async (_req, reply) =>
    sendStaticFile(reply, appJsPath, 'application/javascript; charset=utf-8')
  );
  app.get('/assets/logo-biovolt.jpg', async (_req, reply) =>
    sendBinaryFile(reply, logoPath, 'image/jpeg')
  );

  app.get('/api/public-config', async () => ({
    whatsappBotNumber: options.whatsappBotNumber,
    planBasicoPriceLabel: options.planBasicoPriceLabel,
    planFamiliarPriceLabel: options.planFamiliarPriceLabel,
  }));

  app.post('/api/register', async (req: FastifyRequest, reply: FastifyReply) => {
    // Desempaquetar req.body si el parser global rawBody de webhookHandler lo envolvió
    const rawBodyObj = req.body as { parsed?: unknown } | unknown;
    const payloadCandidate =
      rawBodyObj && typeof rawBodyObj === 'object' && 'parsed' in rawBodyObj
        ? (rawBodyObj as { parsed: unknown }).parsed
        : rawBodyObj;

    const parsed = webRegistrationSchema.safeParse(payloadCandidate);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? 'Datos de registro inválidos.';
      return reply.code(400).send({ error: firstIssue });
    }

    const data = parsed.data;
    const normalizedPhone = normalizeWhatsAppPhone(data.phoneNumber);
    if (!normalizedPhone) {
      return reply.code(400).send({
        error:
          'Ingresa un número de WhatsApp válido con código de país (ej. +51 900 123 456, +57 300 123 4567).',
      });
    }

    const isPeru =
      data.country.trim().toLowerCase() === 'perú' || data.country.trim().toLowerCase() === 'peru';
    const normalizedCountry = isPeru ? 'Perú' : data.country.trim();
    const effectiveRegionPeru: PeruRegion | null = isPeru ? (data.regionPeru ?? null) : null;

    const evaluation = evaluateWebTrafficLight(data.conditions, data.age);
    const passwordHash = hashPassword(data.password);

    try {
      const saved = await options.persistence.registerLeadOrBlocked({
        phoneNumber: normalizedPhone,
        fullName: data.fullName,
        email: data.email.trim().toLowerCase(),
        passwordHash,
        age: data.age,
        sex: data.sex,
        country: normalizedCountry,
        regionPeru: effectiveRegionPeru,
        primaryGoal: data.primaryGoal,
        conditions: data.conditions,
        medications: data.medications,
        trafficLight: evaluation.trafficLight,
        status: evaluation.status,
      });

      if (saved.emailAlreadyInUse) {
        return reply.code(409).send({
          error:
            'Ese correo electrónico ya está registrado con otro número. Inicia sesión en /app o usa otro correo.',
        });
      }

      const botDigits = options.whatsappBotNumber.replace(/\D/g, '');
      const prefilledText = encodeURIComponent(
        `Hola, soy ${data.fullName}. Acabo de completar mi registro web.`
      );
      const whatsappUrl =
        evaluation.canProceedToWhatsApp && botDigits
          ? `https://wa.me/${botDigits}?text=${prefilledText}`
          : null;

      if (saved.alreadyActiveSubscriber) {
        return reply.code(200).send({
          trafficLight: saved.effectiveTrafficLight,
          status: saved.effectiveStatus,
          normalizedPhone,
          canProceedToWhatsApp: true,
          whatsappUrl: botDigits ? `https://wa.me/${botDigits}?text=${prefilledText}` : null,
          message:
            'Tu número ya cuenta con un acompañamiento activo. Puedes continuar directamente en tu chat de WhatsApp.',
        });
      }

      // Si el semáforo es VERDE/AMARILLO y hay plantilla de bienvenida aprobada en Meta, enviarla por WhatsApp
      let welcomeTemplateSent = false;
      if (
        evaluation.canProceedToWhatsApp &&
        options.whatsappProvider &&
        options.welcomeTemplateName?.trim()
      ) {
        try {
          await options.whatsappProvider.sendTemplateMessage(normalizedPhone, {
            templateName: options.welcomeTemplateName.trim(),
            languageCode: options.templateLanguageCode || 'es',
            bodyParams: [data.fullName, data.primaryGoal],
          });
          welcomeTemplateSent = true;
        } catch (tplErr) {
          req.log.error(
            { err: tplErr, normalizedPhone },
            'No se pudo enviar plantilla de bienvenida por WhatsApp tras el registro web'
          );
        }
      }

      // Auto-login automático tras el registro para que pueda ir directo a /app o pagar sin volver a loguearse
      if (saved.userId && options.sessionSecret) {
        const maxAgeSeconds = 7 * 24 * 60 * 60;
        const sessionToken = signSessionToken(
          {
            role: 'user',
            sub: saved.userId,
            exp: Date.now() + maxAgeSeconds * 1000,
          },
          options.sessionSecret
        );
        setSessionCookie(
          reply,
          USER_SESSION_COOKIE,
          sessionToken,
          maxAgeSeconds,
          Boolean(options.isProduction)
        );
      }

      // Si llegó por invitación de Plan Familiar (?invite=...), activar su cupo automáticamente
      let familyInviteClaimed = false;
      let effectiveStatus = evaluation.status;
      let responseMessage = evaluation.message;
      if (saved.userId && data.inviteToken && options.familyService) {
        try {
          const claim = await options.familyService.claimFamilyInvite({
            inviteToken: data.inviteToken,
            userId: saved.userId,
            trafficLight: evaluation.trafficLight,
          });
          if (claim.claimed) {
            familyInviteClaimed = true;
            effectiveStatus = 'ONBOARDING';
            responseMessage =
              '¡Tu cupo del Plan Familiar quedó activado con chat 100 % privado! Ya no necesitas pagar nada: entra a WhatsApp para iniciar tu Día 1.';
          }
        } catch (invErr) {
          req.log.error(
            { err: invErr, userId: saved.userId },
            'No se pudo reclamar invitación familiar tras registro'
          );
        }
      }

      return reply.code(201).send({
        trafficLight: evaluation.trafficLight,
        status: effectiveStatus,
        normalizedPhone,
        canProceedToWhatsApp: evaluation.canProceedToWhatsApp,
        whatsappUrl,
        welcomeTemplateSent,
        familyInviteClaimed,
        message: responseMessage,
      });
    } catch (err) {
      req.log.error({ err }, 'Error guardando registro web en Supabase');
      return reply.code(500).send({
        error: 'No pudimos guardar tu registro en este momento. Intenta nuevamente en unos segundos.',
      });
    }
  });
}
