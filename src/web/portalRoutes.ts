import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { evaluateClinicalGuardrails } from '../agent/guardrails/clinicalGuardrails.js';
import type { LabFlagCode } from '../config/constants.js';
import type { AppSupabaseClient } from '../db/supabaseClient.js';
import type { BiologicalProfileRecord, UserRecord } from '../db/types.js';
import type { WhatsAppProvider } from '../whatsapp/types.js';
import { buildPersonalizedCuriousFacts } from './curiousFacts.js';
import { normalizeWhatsAppPhone } from './registerRoute.js';
import {
  clearSessionCookie,
  extractJsonBody,
  generateOtpCode,
  getCookieFromRequest,
  hashOtpCode,
  setSessionCookie,
  signSessionToken,
  USER_SESSION_COOKIE,
  verifySessionToken,
} from './sessionAuth.js';

const requestOtpSchema = z.object({
  phoneNumber: z.string().trim().min(7).max(25),
});

const verifyOtpSchema = z.object({
  phoneNumber: z.string().trim().min(7).max(25),
  code: z.string().trim().regex(/^\d{6}$/, 'El código debe tener 6 dígitos'),
});

export interface PortalStatsSummary {
  totalTurns: number;
  topSkills: Array<{ skill: string; count: number }>;
  lastInteractionAt: string | null;
}

export interface PortalStore {
  findUserByPhone(phoneNumber: string): Promise<UserRecord | null>;
  findUserById(userId: string): Promise<UserRecord | null>;
  getProfileByUserId(userId: string): Promise<BiologicalProfileRecord | null>;
  getConfirmedLabFlags(userId: string): Promise<LabFlagCode[]>;
  getUserStats(userId: string): Promise<PortalStatsSummary>;
  saveOtpCode(input: {
    userId: string;
    phoneNumber: string;
    codeHash: string;
    expiresAt: string;
  }): Promise<void>;
  verifyAndConsumeOtp(phoneNumber: string, codeHash: string): Promise<{ ok: boolean; userId?: string; reason?: string }>;
}

export class SupabasePortalStore implements PortalStore {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async findUserByPhone(phoneNumber: string): Promise<UserRecord | null> {
    const { data, error } = await this.supabase
      .from('users')
      .select('*')
      .eq('phone_number', phoneNumber)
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

  async saveOtpCode(input: {
    userId: string;
    phoneNumber: string;
    codeHash: string;
    expiresAt: string;
  }): Promise<void> {
    const { error } = await this.supabase.from('auth_otp_codes').insert({
      user_id: input.userId,
      phone_number: input.phoneNumber,
      code_hash: input.codeHash,
      expires_at: input.expiresAt,
    });
    if (error) throw new Error(`Error guardando OTP: ${error.message}`);
  }

  async verifyAndConsumeOtp(
    phoneNumber: string,
    codeHash: string
  ): Promise<{ ok: boolean; userId?: string; reason?: string }> {
    const { data, error } = await this.supabase
      .from('auth_otp_codes')
      .select('*')
      .eq('phone_number', phoneNumber)
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw new Error(`Error verificando OTP: ${error.message}`);
    if (!data) {
      return { ok: false, reason: 'No hay un código activo. Solicita uno nuevo.' };
    }

    if (Number(data.attempts ?? 0) >= 5) {
      return { ok: false, reason: 'Demasiados intentos fallidos. Solicita un código nuevo.' };
    }

    if (new Date(String(data.expires_at)).getTime() < Date.now()) {
      return { ok: false, reason: 'El código expiró. Solicita uno nuevo.' };
    }

    if (String(data.code_hash) !== codeHash) {
      await this.supabase
        .from('auth_otp_codes')
        .update({ attempts: Number(data.attempts ?? 0) + 1 })
        .eq('id', data.id);
      return { ok: false, reason: 'Código incorrecto. Verifica los 6 dígitos en tu WhatsApp.' };
    }

    await this.supabase
      .from('auth_otp_codes')
      .update({ consumed_at: new Date().toISOString() })
      .eq('id', data.id);

    return { ok: true, userId: String(data.user_id) };
  }
}

export interface PortalRoutesOptions {
  webDir: string;
  store: PortalStore;
  whatsappProvider: Pick<WhatsAppProvider, 'sendTextMessage'>;
  sessionSecret: string;
  isProduction: boolean;
  whatsappBotNumber: string;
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

  // 1. Solicitar OTP de 6 dígitos por WhatsApp
  app.post('/api/portal/request-otp', async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = requestOtpSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ingresa un número de WhatsApp válido.' });
    }

    const normalizedPhone = normalizeWhatsAppPhone(parsed.data.phoneNumber);
    if (!normalizedPhone) {
      return reply.code(400).send({ error: 'Número de WhatsApp inválido (ej. 941523331).' });
    }

    const user = await options.store.findUserByPhone(normalizedPhone);
    if (!user) {
      return reply.code(404).send({
        error: 'Este número aún no está registrado. Completa primero tu registro en la página principal.',
      });
    }

    const code = generateOtpCode();
    const codeHash = hashOtpCode(normalizedPhone, code, options.sessionSecret);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await options.store.saveOtpCode({
      userId: user.id,
      phoneNumber: normalizedPhone,
      codeHash,
      expiresAt,
    });

    await options.whatsappProvider.sendTextMessage(
      normalizedPhone,
      `Tu código de acceso a tu perfil *BioVolt* es: *${code}*\n\nVálido por 10 minutos. No lo compartas con nadie.`
    );

    return reply.code(200).send({
      ok: true,
      normalizedPhone,
      message: 'Te enviamos un código de 6 dígitos a tu WhatsApp.',
    });
  });

  // 2. Verificar OTP y abrir sesión HttpOnly
  app.post('/api/portal/verify-otp', async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = verifyOtpSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ingresa tu número y el código de 6 dígitos.' });
    }

    const normalizedPhone = normalizeWhatsAppPhone(parsed.data.phoneNumber);
    if (!normalizedPhone) {
      return reply.code(400).send({ error: 'Número inválido.' });
    }

    const codeHash = hashOtpCode(normalizedPhone, parsed.data.code, options.sessionSecret);
    const result = await options.store.verifyAndConsumeOtp(normalizedPhone, codeHash);

    if (!result.ok || !result.userId) {
      return reply.code(401).send({ error: result.reason ?? 'Código inválido.' });
    }

    const maxAgeSeconds = 7 * 24 * 60 * 60;
    const token = signSessionToken(
      {
        role: 'user',
        sub: result.userId,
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

  // 3. Dashboard del usuario autenticado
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

    const botDigits = options.whatsappBotNumber.replace(/\D/g, '');

    return reply.code(200).send({
      user: {
        fullName: user.full_name ?? 'Usuario BioVolt',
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
        regionPeru: profile.region_peru,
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
      whatsappUrl: botDigits ? `https://wa.me/${botDigits}` : null,
    });
  });
}
