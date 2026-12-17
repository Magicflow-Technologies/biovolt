import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { evaluateClinicalGuardrails } from '../agent/guardrails/clinicalGuardrails.js';
import type { LabFlagCode } from '../config/constants.js';
import type { AppSupabaseClient } from '../db/supabaseClient.js';
import type { BiologicalProfileRecord, UserRecord } from '../db/types.js';
import {
  normalizePeruPhoneNumber,
  type FamilyPlanService,
} from '../family/familyPlanService.js';
import {
  detectVisitorCountryCode,
  getPlansForTier,
  resolvePricingTier,
} from '../payments/pricingTier.js';
import type { SupportChatStore } from '../support/supportChatStore.js';
import { buildPersonalizedCuriousFacts } from './curiousFacts.js';
import {
  clearSessionCookie,
  extractJsonBody,
  getCookieFromRequest,
  setSessionCookie,
  signSessionToken,
  USER_SESSION_COOKIE,
  verifyPassword,
  verifySessionToken,
} from './sessionAuth.js';

const portalLoginSchema = z.object({
  email: z.string().trim().email('Ingresa un correo electrónico válido'),
  password: z.string().min(1, 'Ingresa tu contraseña'),
});

const changePhoneSchema = z.object({
  currentPassword: z.string().min(1, 'Ingresa tu contraseña actual para confirmar'),
  newPhoneNumber: z.string().trim().min(9, 'Ingresa un número de WhatsApp válido').max(20),
});

const assignFamilySeatSchema = z.object({
  seatNumber: z.coerce.number().int().min(2).max(6),
  memberName: z.string().trim().min(2, 'Ingresa el nombre del familiar').max(80),
  memberPhone: z.string().trim().min(9, 'Ingresa el número de WhatsApp del familiar').max(20),
});

const supportMessageSchema = z.object({
  message: z.string().trim().min(2, 'Escribe tu consulta (mínimo 2 caracteres)').max(1200),
});

export interface PortalStatsSummary {
  totalTurns: number;
  topSkills: Array<{ skill: string; count: number }>;
  lastInteractionAt: string | null;
}

export interface PortalPaymentItem {
  id: string;
  planCode: string;
  amountPen: number;
  amountUsd?: number | null;
  currency?: 'PEN' | 'USD';
  provider?: string;
  durationDays: number;
  status: string;
  paymentMethod: string | null;
  createdAt: string;
  approvedAt: string | null;
}

export interface PortalStore {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(userId: string): Promise<UserRecord | null>;
  findUserByPhone?(phoneNumber: string): Promise<UserRecord | null>;
  updateUserPhoneNumber?(userId: string, newPhoneNumber: string): Promise<UserRecord>;
  getProfileByUserId(userId: string): Promise<BiologicalProfileRecord | null>;
  getConfirmedLabFlags(userId: string): Promise<LabFlagCode[]>;
  getUserStats(userId: string): Promise<PortalStatsSummary>;
  getUserPayments?(userId: string): Promise<PortalPaymentItem[]>;
}

export class SupabasePortalStore implements PortalStore {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    const { data, error } = await this.supabase
      .from('users')
      .select('*')
      .ilike('email', normalized)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as UserRecord | null;
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    const { data, error } = await this.supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as UserRecord | null;
  }

  async findUserByPhone(phoneNumber: string): Promise<UserRecord | null> {
    const { data, error } = await this.supabase
      .from('users')
      .select('*')
      .eq('phone_number', phoneNumber)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as UserRecord | null;
  }

  async updateUserPhoneNumber(userId: string, newPhoneNumber: string): Promise<UserRecord> {
    const { data, error } = await this.supabase
      .from('users')
      .update({ phone_number: newPhoneNumber })
      .eq('id', userId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    // Mantener sincronizado el teléfono en membresías activas de grupo familiar (si existe)
    try {
      await this.supabase
        .from('family_group_members')
        .update({ invited_phone: newPhoneNumber })
        .eq('user_id', userId)
        .eq('status', 'ACTIVE');
    } catch {
      // Si la migración 0008 aún no corrió, no bloquear la actualización principal
    }

    return data as UserRecord;
  }

  async getProfileByUserId(userId: string): Promise<BiologicalProfileRecord | null> {
    const { data, error } = await this.supabase
      .from('biological_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      ...(data as BiologicalProfileRecord),
      baseline_conditions: data.baseline_conditions ?? [],
      medications: data.medications ?? [],
      dietary_preferences: data.dietary_preferences ?? {},
      pending_profile_confirmations: Array.isArray(data.pending_profile_confirmations)
        ? data.pending_profile_confirmations
        : [],
    };
  }

  async getConfirmedLabFlags(userId: string): Promise<LabFlagCode[]> {
    const { data, error } = await this.supabase
      .from('user_lab_flags')
      .select('flag_code')
      .eq('user_id', userId)
      .eq('confirmed_by_user', true);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => String(r.flag_code) as LabFlagCode);
  }

  async getUserStats(userId: string): Promise<PortalStatsSummary> {
    const { data, error } = await this.supabase
      .from('agent_audit_logs')
      .select('loaded_primary_skills, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) throw new Error(error.message);

    const rows = data ?? [];
    const skillCounts = new Map<string, number>();
    for (const row of rows) {
      for (const skill of (row.loaded_primary_skills as string[] | null) ?? []) {
        skillCounts.set(skill, (skillCounts.get(skill) ?? 0) + 1);
      }
    }

    const topSkills = Array.from(skillCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([skill, count]) => ({ skill, count }));

    return {
      totalTurns: rows.length,
      topSkills,
      lastInteractionAt: rows[0]?.created_at ? String(rows[0].created_at) : null,
    };
  }

  async getUserPayments(userId: string): Promise<PortalPaymentItem[]> {
    try {
      const { data, error } = await this.supabase
        .from('payments')
        .select('id, plan_code, amount_pen, amount_usd, currency, provider, duration_days, status, payment_method, created_at, approved_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20);

      if (error) return [];

      return (data ?? []).map((row) => ({
        id: String(row.id),
        planCode: String(row.plan_code),
        amountPen: Number(row.amount_pen ?? 0),
        amountUsd: row.amount_usd !== null && row.amount_usd !== undefined ? Number(row.amount_usd) : null,
        currency: row.currency === 'USD' ? 'USD' : 'PEN',
        provider: row.provider ? String(row.provider) : 'MERCADO_PAGO',
        durationDays: Number(row.duration_days ?? 30),
        status: String(row.status),
        paymentMethod: row.payment_method ? String(row.payment_method) : null,
        createdAt: String(row.created_at),
        approvedAt: row.approved_at ? String(row.approved_at) : null,
      }));
    } catch {
      return [];
    }
  }
}

export interface PortalRoutesOptions {
  webDir: string;
  store: PortalStore;
  familyService?: FamilyPlanService;
  supportChatStore?: SupportChatStore;
  appPublicUrl?: string;
  sessionSecret: string;
  isProduction: boolean;
  whatsappBotNumber: string;
  supportWhatsappNumber: string;
  monthlyQuotaPlanBasico: number;
  monthlyQuotaPlanFamiliar: number;
  leadMaxMessages: number;
}

const GUARDRAIL_FRIENDLY_LABELS: Record<string, string> = {
  TRANSPLANT_AUTO_RED: 'Protección trasplante / inmunosupresores (visto bueno médico obligatorio)',
  BLOCK_HIGH_SODIUM: 'Bloqueo de sal alta, suero hipertónico y bicarbonato',
  BLOCK_CHOLAGOGUES_AND_HEAVY_FAT: 'Bloqueo de hierbas colagogas y grasas bruscas (cuidado biliar)',
  BLOCK_PREGNANCY_INFANT_FASTING: 'Protección embarazo/lactancia o infancia (cero ayunos restrictivos)',
  BLOCK_MEDICATION_MODIFICATION: 'Respeto estricto de medicación recetada (solo tu médico ajusta dosis)',
};

const SKILL_FRIENDLY_LABELS: Record<string, string> = {
  '00-embudo-cierre': 'Diagnóstico inicial',
  '01-linea-base': 'Ficha biológica y línea base',
  '02-equilibrio-hidroelectrolitico': 'Hidratación y electrolitos',
  '03-alimentacion-alta-densidad': 'Alimentación de alta densidad',
  '04-descanso-hepatico-ventanas': 'Descanso hepático y cenas',
  '05-condiciones-especificas': 'Adaptaciones y condiciones',
  '06-vida-social-y-rescate': 'Vida social y rescate',
  '07-mantenimiento-y-fuerza': 'Fuerza y mantenimiento',
  '08-escalamiento-y-examenes': 'Exámenes y seguridad clínica',
  '09-respaldo-cientifico-y-debates': 'Evidencia científica',
};

export function registerPortalRoutes(app: FastifyInstance, options: PortalRoutesOptions): void {
  const portalHtmlPath = path.join(options.webDir, 'app-portal.html');
  const portalJsPath = path.join(options.webDir, 'portal.js');

  app.get('/app', async (_req, reply) => {
    const html = await readFile(portalHtmlPath, 'utf-8');
    return reply.code(200).type('text/html; charset=utf-8').send(html);
  });

  app.get('/portal.js', async (_req, reply) => {
    const js = await readFile(portalJsPath, 'utf-8');
    return reply.code(200).type('application/javascript; charset=utf-8').send(js);
  });

  app.get('/api/portal/support-info', async () => {
    const digits = options.supportWhatsappNumber.replace(/\D/g, '');
    const msg = encodeURIComponent(
      'Hola, olvidé mi contraseña de acceso al perfil web de BioVolt. ¿Me ayudas a restablecerla?'
    );
    return {
      supportWhatsappNumber: digits,
      supportWhatsappUrl: `https://wa.me/${digits}?text=${msg}`,
    };
  });

  // 1. Login con correo electrónico y contraseña
  app.post('/api/portal/login', async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = portalLoginSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ingresa tu correo electrónico y contraseña.' });
    }

    const user = await options.store.findUserByEmail(parsed.data.email);
    if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
      return reply.code(401).send({
        error: 'Correo o contraseña incorrectos. Si olvidaste tu clave, escríbenos a soporte.',
      });
    }

    const maxAgeSeconds = 7 * 24 * 60 * 60;
    const token = signSessionToken(
      {
        role: 'user',
        sub: user.id,
        exp: Date.now() + maxAgeSeconds * 1000,
      },
      options.sessionSecret
    );

    setSessionCookie(reply, USER_SESSION_COOKIE, token, maxAgeSeconds, options.isProduction);
    return reply.code(200).send({ ok: true });
  });

  app.post('/api/portal/logout', async (_req, reply) => {
    clearSessionCookie(reply, USER_SESSION_COOKIE);
    return reply.code(200).send({ ok: true });
  });

  // 2. Dashboard del usuario autenticado
  app.get('/api/portal/me', async (req: FastifyRequest, reply: FastifyReply) => {
    const cookieVal = getCookieFromRequest(req, USER_SESSION_COOKIE);
    const session = verifySessionToken(cookieVal, options.sessionSecret, 'user');
    if (!session) {
      return reply.code(401).send({ error: 'Sesión no iniciada o expirada.' });
    }

    const user = await options.store.findUserById(session.sub);
    if (!user) {
      clearSessionCookie(reply, USER_SESSION_COOKIE);
      return reply.code(401).send({ error: 'Usuario no encontrado.' });
    }

    const profile: BiologicalProfileRecord = (await options.store.getProfileByUserId(user.id)) ?? {
      id: '',
      user_id: user.id,
      age: null,
      sex: null,
      region_peru: null,
      baseline_conditions: [],
      medications: [],
      dietary_preferences: {},
      current_goals: null,
      pending_profile_confirmations: [],
      created_at: user.created_at,
      updated_at: user.updated_at,
    };

    const labFlags = await options.store.getConfirmedLabFlags(user.id);
    const stats = await options.store.getUserStats(user.id);
    const payments = options.store.getUserPayments
      ? await options.store.getUserPayments(user.id)
      : [];
    let family = null;
    if (options.familyService) {
      try {
        family = await options.familyService.getUserFamilySummary(
          user.id,
          options.appPublicUrl ?? 'https://biovolt.dashbportal.com'
        );
      } catch {
        family = null;
      }
    }
    const guardrails = evaluateClinicalGuardrails(user, profile, labFlags);
    const curiousFacts = buildPersonalizedCuriousFacts(user, profile, labFlags, guardrails);

    const isLead = user.status === 'LEAD';
    const quotaLimit = isLead
      ? options.leadMaxMessages
      : user.plan_type === 'PLAN_FAMILIAR'
        ? options.monthlyQuotaPlanFamiliar
        : options.monthlyQuotaPlanBasico;
    const quotaUsed = isLead ? user.lead_message_count : user.monthly_message_count;
    const quotaPct = Math.min(100, Math.round((quotaUsed / Math.max(1, quotaLimit)) * 100));

    const nowMs = Date.now();
    const daysInPhase = user.phase_started_at
      ? Math.max(1, Math.floor((nowMs - new Date(user.phase_started_at).getTime()) / 86_400_000) + 1)
      : null;
    const daysUntilEvaluation = user.next_evaluation_at
      ? Math.max(0, Math.ceil((new Date(user.next_evaluation_at).getTime() - nowMs) / 86_400_000))
      : null;

    const ipCountryCode = await detectVisitorCountryCode(req);
    const pricingTier = resolvePricingTier({
      userCountry: profile.country,
      phoneNumber: user.phone_number,
      ipCountryCode,
    });
    const pricingPlans = getPlansForTier(pricingTier);
    let supportUnreadCount = 0;
    if (options.supportChatStore) {
      try {
        supportUnreadCount = await options.supportChatStore.countUnreadForUser(user.id);
      } catch {
        supportUnreadCount = 0;
      }
    }

    const botDigits = options.whatsappBotNumber.replace(/\D/g, '');

    return reply.code(200).send({
      user: {
        fullName: user.full_name ?? 'Usuario BioVolt',
        email: user.email ?? null,
        phoneNumber: user.phone_number,
        status: user.status,
        trafficLight: guardrails.forcedTrafficLight ?? user.traffic_light,
        planType: user.plan_type,
        subscriptionStatus: user.subscription_status,
        subscriptionExpiresAt: user.subscription_expires_at,
        phaseStartedAt: user.phase_started_at,
        nextEvaluationAt: user.next_evaluation_at,
        daysInPhase,
        daysUntilEvaluation,
      },
      profile: {
        age: profile.age,
        sex: profile.sex,
        country: profile.country ?? 'Perú',
        regionPeru: profile.region_peru,
        weightKg: profile.weight_kg ?? null,
        waistReference: profile.waist_reference ?? null,
        dietIntensity: profile.diet_intensity ?? null,
        workRoutine: profile.work_routine ?? null,
        cookingMode: profile.cooking_mode ?? null,
        conversationSummary: profile.conversation_summary ?? null,
        currentGoals: profile.current_goals,
        baselineConditions: profile.baseline_conditions,
        medications: profile.medications,
        confirmedLabFlags: labFlags,
        pendingConfirmationsCount: profile.pending_profile_confirmations.length,
      },
      guardrails: guardrails.activeCodes.map((code) => ({
        code,
        label: GUARDRAIL_FRIENDLY_LABELS[code] ?? code,
      })),
      usage: {
        used: quotaUsed,
        limit: quotaLimit,
        percent: quotaPct,
        isLeadCap: isLead,
        quotaResetAt: user.quota_reset_at,
        totalTurns: stats.totalTurns,
        lastInteractionAt: stats.lastInteractionAt,
        topTopics: stats.topSkills.map((s) => ({
          label: SKILL_FRIENDLY_LABELS[s.skill] ?? s.skill,
          count: s.count,
        })),
      },
      curiousFacts,
      payments,
      family,
      supportUnreadCount,
      pricing: {
        tier: pricingTier,
        currency: pricingTier === 'TIER1_USD' ? 'USD' : 'PEN',
        provider: pricingTier === 'TIER1_USD' ? 'PAYPAL' : 'MERCADO_PAGO',
        plans: pricingPlans,
      },
      whatsappUrl: botDigits ? `https://wa.me/${botDigits}` : null,
    });
  });

  // Cambio de número de WhatsApp propio (misma persona -> mantiene 100 % del historial y ficha)
  app.post('/api/portal/change-phone', async (req: FastifyRequest, reply: FastifyReply) => {
    const cookieVal = getCookieFromRequest(req, USER_SESSION_COOKIE);
    const session = verifySessionToken(cookieVal, options.sessionSecret, 'user');
    if (!session) {
      return reply.code(401).send({ error: 'Sesión no iniciada o expirada.' });
    }

    if (!options.store.updateUserPhoneNumber || !options.store.findUserByPhone) {
      return reply.code(503).send({ error: 'Actualización de número no disponible.' });
    }

    const parsed = changePhoneSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos.' });
    }

    const user = await options.store.findUserById(session.sub);
    if (!user) {
      clearSessionCookie(reply, USER_SESSION_COOKIE);
      return reply.code(401).send({ error: 'Usuario no encontrado.' });
    }

    if (!user.password_hash || !verifyPassword(parsed.data.currentPassword, user.password_hash)) {
      return reply
        .code(401)
        .send({ error: 'La contraseña actual es incorrecta. Verifícala para actualizar tu número.' });
    }

    const normalizedPhone = normalizePeruPhoneNumber(parsed.data.newPhoneNumber);
    if (normalizedPhone.length < 10 || normalizedPhone.length > 15) {
      return reply
        .code(400)
        .send({ error: 'Ingresa un número de WhatsApp válido (ej. 987654321 o 51987654321).' });
    }

    if (normalizedPhone === user.phone_number) {
      return reply.code(400).send({ error: 'Ese ya es tu número de WhatsApp actual.' });
    }

    const collision = await options.store.findUserByPhone(normalizedPhone);
    if (collision && collision.id !== user.id) {
      return reply.code(409).send({
        error:
          'Ese número de WhatsApp ya pertenece a otra cuenta en BioVolt. Si es un error, escríbenos por soporte.',
      });
    }

    const updated = await options.store.updateUserPhoneNumber(user.id, normalizedPhone);
    return reply.code(200).send({
      ok: true,
      phoneNumber: updated.phone_number,
      message:
        '¡Listo! Tu número de WhatsApp fue actualizado conservando todo tu historial, ficha biológica y suscripción.',
    });
  });

  // Gestión de cupos del Plan Familiar (solo Titular)
  app.post('/api/portal/family/assign-seat', async (req: FastifyRequest, reply: FastifyReply) => {
    const cookieVal = getCookieFromRequest(req, USER_SESSION_COOKIE);
    const session = verifySessionToken(cookieVal, options.sessionSecret, 'user');
    if (!session) {
      return reply.code(401).send({ error: 'Sesión no iniciada o expirada.' });
    }

    if (!options.familyService) {
      return reply.code(503).send({ error: 'Gestión de Plan Familiar no disponible.' });
    }

    const parsed = assignFamilySeatSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Datos de acompañante inválidos.' });
    }

    try {
      const result = await options.familyService.assignOrReplaceSeat({
        ownerUserId: session.sub,
        seatNumber: parsed.data.seatNumber,
        memberName: parsed.data.memberName,
        memberPhone: parsed.data.memberPhone,
        appPublicUrl: options.appPublicUrl ?? 'https://biovolt.dashbportal.com',
      });
      return reply.code(200).send({ ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo asignar el cupo familiar.';
      return reply.code(400).send({ error: msg });
    }
  });

  // Chat de soporte del usuario (/app -> pestaña Soporte)
  app.get('/api/portal/support/messages', async (req: FastifyRequest, reply: FastifyReply) => {
    const cookieVal = getCookieFromRequest(req, USER_SESSION_COOKIE);
    const session = verifySessionToken(cookieVal, options.sessionSecret, 'user');
    if (!session) {
      return reply.code(401).send({ error: 'Sesión no iniciada o expirada.' });
    }
    if (!options.supportChatStore) {
      return reply.code(200).send({ messages: [] });
    }

    try {
      const messages = await options.supportChatStore.listMessagesForUser(session.sub);
      await options.supportChatStore.markAdminMessagesReadByUser(session.sub);
      return reply.code(200).send({ messages });
    } catch (err) {
      req.log.error({ err, userId: session.sub }, 'Error cargando chat de soporte del usuario');
      return reply.code(200).send({ messages: [] });
    }
  });

  app.post('/api/portal/support/messages', async (req: FastifyRequest, reply: FastifyReply) => {
    const cookieVal = getCookieFromRequest(req, USER_SESSION_COOKIE);
    const session = verifySessionToken(cookieVal, options.sessionSecret, 'user');
    if (!session) {
      return reply.code(401).send({ error: 'Sesión no iniciada o expirada.' });
    }
    if (!options.supportChatStore) {
      return reply.code(503).send({ error: 'Chat de soporte temporalmente no disponible.' });
    }

    const parsed = supportMessageSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Mensaje inválido.' });
    }

    try {
      const created = await options.supportChatStore.sendUserMessage(
        session.sub,
        parsed.data.message
      );
      return reply.code(201).send({ ok: true, message: created });
    } catch (err) {
      req.log.error({ err, userId: session.sub }, 'Error enviando mensaje de soporte');
      return reply.code(500).send({ error: 'No pudimos enviar tu consulta. Intenta nuevamente.' });
    }
  });
}
