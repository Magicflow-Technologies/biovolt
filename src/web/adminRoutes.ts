import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppSupabaseClient } from '../db/supabaseClient.js';
import type { AdvisorStore } from '../advisors/advisorStore.js';
import type { ConversationalLlmClient } from '../agent/deepseekClient.js';
import {
  resolveEffectiveChecklist,
  type LearningProgressSummary,
} from '../agent/memory/learningChecklist.js';
import { generateAdminMessageSuggestion } from '../agent/proactive/adminSuggestionService.js';
import type { ProactiveFollowupService } from '../agent/proactive/proactiveFollowupService.js';
import type {
  LearningChecklistMap,
  PlanType,
  TrafficLight,
  UserRecord,
  UserStatus,
} from '../db/types.js';
import {
  normalizePeruPhoneNumber,
  type FamilyPlanService,
} from '../family/familyPlanService.js';
import type { SupportChatStore } from '../support/supportChatStore.js';
import type { WhatsAppProvider } from '../whatsapp/types.js';
import {
  ADMIN_SESSION_COOKIE,
  clearSessionCookie,
  extractJsonBody,
  getCookieFromRequest,
  hashPassword,
  setSessionCookie,
  signSessionToken,
  timingSafeStringEqual,
  verifySessionToken,
} from './sessionAuth.js';

const adminLoginSchema = z.object({
  password: z.string().min(1),
});

const adminUserActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('ACTIVATE_PLAN'),
    planType: z.enum(['PLAN_BASICO', 'PLAN_FAMILIAR']).default('PLAN_BASICO'),
    initialStatus: z.enum(['ONBOARDING', 'ACTIVO_FASE_1']).default('ONBOARDING'),
    days: z.coerce.number().int().min(1).max(365).default(30),
    notifyWhatsApp: z.boolean().default(true),
  }),
  z.object({
    action: z.literal('SET_PHASE'),
    status: z.enum(['ONBOARDING', 'ACTIVO_FASE_1', 'ACTIVO_FASE_2', 'ACTIVO_FASE_3']),
  }),
  z.object({
    action: z.literal('PAUSE'),
  }),
  z.object({
    action: z.literal('BLOCK_RED'),
  }),
  z.object({
    action: z.literal('UNBLOCK'),
    trafficLight: z.enum(['VERDE', 'AMARILLO']).default('AMARILLO'),
    status: z.enum(['LEAD', 'ONBOARDING', 'ACTIVO_FASE_1']).default('ACTIVO_FASE_1'),
  }),
  z.object({
    action: z.literal('RESET_QUOTA'),
  }),
  z.object({
    action: z.literal('SET_PASSWORD'),
    newPassword: z.string().min(6, 'Mínimo 6 caracteres').max(72),
  }),
  z.object({
    action: z.literal('CHANGE_PHONE'),
    newPhoneNumber: z.string().trim().min(9, 'Número inválido').max(20),
  }),
]);

export type AdminUserActionPayload = z.infer<typeof adminUserActionSchema>;

export interface AdminUserRow {
  user: UserRecord;
  country?: string | null;
  regionPeru: string | null;
  age: number | null;
  currentGoals: string | null;
  baselineConditions: string[];
  confirmedLabFlags: string[];
  lastUserMessageAt?: string | null;
  conversationSummary?: string | null;
  aiIntakeSummary?: string | null;
  cookingMode?: string | null;
  learningChecklist?: LearningChecklistMap | null;
}

export interface AdminOverviewData {
  counts: {
    totalUsers: number;
    leads: number;
    active: number;
    paused: number;
    blockedRed: number;
    nearOrOverQuota: number;
  };
  deepseek: {
    totalTurnsRecent: number;
    promptTokens: number;
    cachedPromptTokens: number;
    cacheHitRatePct: number;
    avgLatencyMs: number;
    redFlagEvents: number;
  };
  openEscalations: Array<{
    id: string;
    user_id: string;
    reason: string;
    summary: string;
    status: string;
    created_at: string;
  }>;
  suggestedLabCategories: Array<{
    normalized_key: string;
    suggested_name: string;
    occurrence_count: number;
    review_status: string;
  }>;
}

export interface AdminStore {
  listUsersWithProfiles(): Promise<AdminUserRow[]>;
  getUserContextForAdmin?(userId: string): Promise<AdminUserRow | null>;
  getUserById(userId: string): Promise<UserRecord | null>;
  findUserByPhone?(phoneNumber: string): Promise<UserRecord | null>;
  updateUserFields(userId: string, fields: Partial<UserRecord>): Promise<UserRecord>;
  deleteUserById(userId: string): Promise<void>;
  getOverviewMetrics(): Promise<Omit<AdminOverviewData, 'counts'>>;
  logAdminAction(targetUserId: string | null, action: string, details: Record<string, unknown>): Promise<void>;
}

export class SupabaseAdminStore implements AdminStore {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async listUsersWithProfiles(): Promise<AdminUserRow[]> {
    const [usersRes, profilesRes, flagsRes, lastMsgsRes] = await Promise.all([
      this.supabase.from('users').select('*').order('updated_at', { ascending: false }).limit(500),
      this.supabase
        .from('biological_profiles')
        .select(
          'user_id, country, region_peru, age, current_goals, baseline_conditions, conversation_summary, ai_intake_summary, cooking_mode, learning_checklist'
        ),
      this.supabase
        .from('user_lab_flags')
        .select('user_id, flag_code')
        .eq('confirmed_by_user', true),
      this.supabase
        .from('conversation_messages')
        .select('user_id, created_at')
        .eq('role', 'user')
        .order('created_at', { ascending: false })
        .limit(2000),
    ]);

    if (usersRes.error) throw new Error(usersRes.error.message);
    if (profilesRes.error) throw new Error(profilesRes.error.message);
    if (flagsRes.error) throw new Error(flagsRes.error.message);
    if (lastMsgsRes.error) throw new Error(lastMsgsRes.error.message);

    const profileByUser = new Map<
      string,
      {
        country: string | null;
        region_peru: string | null;
        age: number | null;
        current_goals: string | null;
        baseline_conditions: string[];
        conversation_summary: string | null;
        ai_intake_summary: string | null;
        cooking_mode: string | null;
        learning_checklist: LearningChecklistMap | null;
      }
    >();

    for (const p of profilesRes.data ?? []) {
      profileByUser.set(String(p.user_id), {
        country: (p.country as string | null) ?? null,
        region_peru: (p.region_peru as string | null) ?? null,
        age: typeof p.age === 'number' ? p.age : null,
        current_goals: (p.current_goals as string | null) ?? null,
        baseline_conditions: Array.isArray(p.baseline_conditions)
          ? (p.baseline_conditions as string[])
          : [],
        conversation_summary: (p.conversation_summary as string | null) ?? null,
        ai_intake_summary: (p.ai_intake_summary as string | null) ?? null,
        cooking_mode: (p.cooking_mode as string | null) ?? null,
        learning_checklist: (p.learning_checklist as LearningChecklistMap | null) ?? null,
      });
    }

    const flagsByUser = new Map<string, string[]>();
    for (const f of flagsRes.data ?? []) {
      const uid = String(f.user_id);
      const list = flagsByUser.get(uid) ?? [];
      list.push(String(f.flag_code));
      flagsByUser.set(uid, list);
    }

    const lastMsgByUser = new Map<string, string>();
    for (const m of lastMsgsRes.data ?? []) {
      const uid = String(m.user_id);
      if (!lastMsgByUser.has(uid) && m.created_at) {
        lastMsgByUser.set(uid, String(m.created_at));
      }
    }

    return ((usersRes.data ?? []) as UserRecord[]).map((user) => {
      const prof = profileByUser.get(user.id);
      return {
        user,
        country: prof?.country ?? null,
        regionPeru: prof?.region_peru ?? null,
        age: prof?.age ?? null,
        currentGoals: prof?.current_goals ?? null,
        baselineConditions: prof?.baseline_conditions ?? [],
        confirmedLabFlags: flagsByUser.get(user.id) ?? [],
        lastUserMessageAt: lastMsgByUser.get(user.id) ?? null,
        conversationSummary: prof?.conversation_summary ?? null,
        aiIntakeSummary: prof?.ai_intake_summary ?? null,
        cookingMode: prof?.cooking_mode ?? null,
        learningChecklist: prof?.learning_checklist ?? null,
      };
    });
  }

  async getUserContextForAdmin(userId: string): Promise<AdminUserRow | null> {
    const [userRes, profileRes, flagsRes, lastMsgRes] = await Promise.all([
      this.supabase.from('users').select('*').eq('id', userId).maybeSingle(),
      this.supabase
        .from('biological_profiles')
        .select(
          'country, region_peru, age, current_goals, baseline_conditions, conversation_summary, ai_intake_summary, cooking_mode, learning_checklist'
        )
        .eq('user_id', userId)
        .maybeSingle(),
      this.supabase
        .from('user_lab_flags')
        .select('flag_code')
        .eq('user_id', userId)
        .eq('confirmed_by_user', true),
      this.supabase
        .from('conversation_messages')
        .select('created_at')
        .eq('user_id', userId)
        .eq('role', 'user')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (userRes.error) throw new Error(userRes.error.message);
    if (!userRes.data) return null;

    const prof = profileRes.data;
    return {
      user: userRes.data as UserRecord,
      country: (prof?.country as string | null) ?? null,
      regionPeru: (prof?.region_peru as string | null) ?? null,
      age: typeof prof?.age === 'number' ? prof.age : null,
      currentGoals: (prof?.current_goals as string | null) ?? null,
      baselineConditions: Array.isArray(prof?.baseline_conditions)
        ? (prof.baseline_conditions as string[])
        : [],
      confirmedLabFlags: (flagsRes.data ?? []).map((f) => String(f.flag_code)),
      lastUserMessageAt: (lastMsgRes.data?.created_at as string | null) ?? null,
      conversationSummary: (prof?.conversation_summary as string | null) ?? null,
      aiIntakeSummary: (prof?.ai_intake_summary as string | null) ?? null,
      cookingMode: (prof?.cooking_mode as string | null) ?? null,
      learningChecklist: (prof?.learning_checklist as LearningChecklistMap | null) ?? null,
    };
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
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

  async updateUserFields(userId: string, fields: Partial<UserRecord>): Promise<UserRecord> {
    const { data, error } = await this.supabase
      .from('users')
      .update(fields)
      .eq('id', userId)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return data as UserRecord;
  }

  async deleteUserById(userId: string): Promise<void> {
    const { error } = await this.supabase.from('users').delete().eq('id', userId);
    if (error) throw new Error(`Error eliminando usuario: ${error.message}`);
  }

  async getOverviewMetrics(): Promise<Omit<AdminOverviewData, 'counts'>> {
    const [auditsRes, escRes, sugRes] = await Promise.all([
      this.supabase
        .from('agent_audit_logs')
        .select('prompt_tokens, cached_prompt_tokens, latency_ms, router_urgency')
        .order('created_at', { ascending: false })
        .limit(500),
      this.supabase
        .from('human_escalations')
        .select('id, user_id, reason, summary, status, created_at')
        .neq('status', 'RESOLVED')
        .order('created_at', { ascending: false })
        .limit(20),
      this.supabase
        .from('suggested_lab_categories')
        .select('normalized_key, suggested_name, occurrence_count, review_status')
        .order('occurrence_count', { ascending: false })
        .limit(20),
    ]);

    if (auditsRes.error) throw new Error(auditsRes.error.message);
    if (escRes.error) throw new Error(escRes.error.message);
    if (sugRes.error) throw new Error(sugRes.error.message);

    const audits = auditsRes.data ?? [];
    let promptTokens = 0;
    let cachedPromptTokens = 0;
    let latencySum = 0;
    let redFlagEvents = 0;

    for (const row of audits) {
      promptTokens += Number(row.prompt_tokens ?? 0);
      cachedPromptTokens += Number(row.cached_prompt_tokens ?? 0);
      latencySum += Number(row.latency_ms ?? 0);
      if (row.router_urgency === 'RED_FLAG') {
        redFlagEvents += 1;
      }
    }

    const cacheHitRatePct =
      promptTokens > 0 ? Math.round((cachedPromptTokens / promptTokens) * 100) : 0;
    const avgLatencyMs = audits.length > 0 ? Math.round(latencySum / audits.length) : 0;

    return {
      deepseek: {
        totalTurnsRecent: audits.length,
        promptTokens,
        cachedPromptTokens,
        cacheHitRatePct,
        avgLatencyMs,
        redFlagEvents,
      },
      openEscalations: (escRes.data ?? []) as AdminOverviewData['openEscalations'],
      suggestedLabCategories: (sugRes.data ?? []) as AdminOverviewData['suggestedLabCategories'],
    };
  }

  async logAdminAction(
    targetUserId: string | null,
    action: string,
    details: Record<string, unknown>
  ): Promise<void> {
    const { error } = await this.supabase.from('admin_audit_logs').insert({
      target_user_id: targetUserId,
      action,
      details,
    });
    if (error) {
      throw new Error(`Error guardando admin_audit_logs: ${error.message}`);
    }
  }
}

export interface AdminRoutesOptions {
  webDir: string;
  store: AdminStore;
  whatsappProvider: Pick<WhatsAppProvider, 'sendTextMessage'>;
  proactiveService?: ProactiveFollowupService;
  familyService?: FamilyPlanService;
  supportChatStore?: SupportChatStore;
  advisorStore?: AdvisorStore;
  llmClient?: Pick<ConversationalLlmClient, 'generateReply'>;
  adminPassword: string;
  sessionSecret: string;
  isProduction: boolean;
  monthlyQuotaPlanBasico: number;
  monthlyQuotaPlanFamiliar: number;
  leadMaxMessages: number;
}

function requireAdminSession(
  req: FastifyRequest,
  reply: FastifyReply,
  sessionSecret: string
): boolean {
  const cookie = getCookieFromRequest(req, ADMIN_SESSION_COOKIE);
  const session = verifySessionToken(cookie, sessionSecret, 'admin');
  if (!session) {
    void reply.code(401).send({ error: 'No autorizado. Inicia sesión como administrador.' });
    return false;
  }
  return true;
}

function enrichUserQuota(
  row: AdminUserRow,
  limits: { basico: number; familiar: number; lead: number }
) {
  const isLead = row.user.status === 'LEAD';
  const quotaLimit = isLead
    ? limits.lead
    : row.user.plan_type === 'PLAN_FAMILIAR'
      ? limits.familiar
      : limits.basico;
  const quotaUsed = isLead ? row.user.lead_message_count : row.user.monthly_message_count;
  const usagePercent = Math.round((quotaUsed / Math.max(1, quotaLimit)) * 100);
  const lastUserMessageAt = row.lastUserMessageAt ?? null;
  const refDateMs = Date.parse(lastUserMessageAt ?? row.user.created_at);
  const inactiveDays = Number.isNaN(refDateMs)
    ? 0
    : Math.max(0, Math.floor((Date.now() - refDateMs) / 86_400_000));

  return {
    id: row.user.id,
    fullName: row.user.full_name ?? 'Sin nombre',
    email: row.user.email ?? null,
    phoneNumber: row.user.phone_number,
    status: row.user.status,
    trafficLight: row.user.traffic_light,
    planType: row.user.plan_type,
    subscriptionStatus: row.user.subscription_status,
    subscriptionExpiresAt: row.user.subscription_expires_at,
    phaseStartedAt: row.user.phase_started_at,
    nextEvaluationAt: row.user.next_evaluation_at,
    quotaUsed,
    quotaLimit,
    usagePercent,
    isNearQuota: usagePercent >= 80 && usagePercent < 100,
    isOverQuota: usagePercent >= 100,
    lastUserMessageAt,
    neverChatted: !lastUserMessageAt,
    inactiveDays,
    country: row.country ?? null,
    regionPeru: row.regionPeru,
    age: row.age,
    currentGoals: row.currentGoals,
    baselineConditions: row.baselineConditions,
    confirmedLabFlags: row.confirmedLabFlags,
    conversationSummary: row.conversationSummary ?? null,
    aiIntakeSummary: row.aiIntakeSummary ?? null,
    cookingMode: row.cookingMode ?? null,
    learningProgress: resolveEffectiveChecklist({
      rawChecklist: row.learningChecklist ?? null,
      baselineConditions: row.baselineConditions,
      labFlags: row.confirmedLabFlags,
      trafficLight: row.user.traffic_light,
    }) as LearningProgressSummary,
    updatedAt: row.user.updated_at,
  };
}

export function registerAdminRoutes(app: FastifyInstance, options: AdminRoutesOptions): void {
  const adminHtmlPath = path.join(options.webDir, 'admin.html');
  const adminJsPath = path.join(options.webDir, 'admin.js');

  app.get('/admin', async (_req, reply) => {
    const html = await readFile(adminHtmlPath, 'utf-8');
    return reply.code(200).type('text/html; charset=utf-8').send(html);
  });

  app.get('/admin.js', async (_req, reply) => {
    const js = await readFile(adminJsPath, 'utf-8');
    return reply.code(200).type('application/javascript; charset=utf-8').send(js);
  });

  app.post('/api/admin/login', async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = adminLoginSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Ingresa la contraseña de administrador.' });
    }

    if (!timingSafeStringEqual(parsed.data.password, options.adminPassword)) {
      return reply.code(401).send({ error: 'Contraseña incorrecta.' });
    }

    const maxAgeSeconds = 12 * 60 * 60;
    const token = signSessionToken(
      {
        role: 'admin',
        sub: 'admin',
        exp: Date.now() + maxAgeSeconds * 1000,
      },
      options.sessionSecret
    );

    setSessionCookie(reply, ADMIN_SESSION_COOKIE, token, maxAgeSeconds, options.isProduction);
    return reply.code(200).send({ ok: true });
  });

  app.post('/api/admin/logout', async (_req, reply) => {
    clearSessionCookie(reply, ADMIN_SESSION_COOKIE);
    return reply.code(200).send({ ok: true });
  });

  app.get('/api/admin/overview', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;

    const [rows, metrics] = await Promise.all([
      options.store.listUsersWithProfiles(),
      options.store.getOverviewMetrics(),
    ]);

    const limits = {
      basico: options.monthlyQuotaPlanBasico,
      familiar: options.monthlyQuotaPlanFamiliar,
      lead: options.leadMaxMessages,
    };

    let leads = 0;
    let active = 0;
    let paused = 0;
    let blockedRed = 0;
    let nearOrOverQuota = 0;

    for (const row of rows) {
      const enriched = enrichUserQuota(row, limits);
      if (row.user.status === 'LEAD') leads += 1;
      else if (row.user.status === 'PAUSADO') paused += 1;
      else if (row.user.status === 'BLOQUEADO_ROJO') blockedRed += 1;
      else active += 1;

      if (enriched.isNearQuota || enriched.isOverQuota) {
        nearOrOverQuota += 1;
      }
    }

    let supportUnreadTotal = 0;
    if (options.supportChatStore) {
      try {
        supportUnreadTotal = await options.supportChatStore.countTotalUnreadForAdmin();
      } catch {
        supportUnreadTotal = 0;
      }
    }

    return reply.code(200).send({
      counts: {
        totalUsers: rows.length,
        leads,
        active,
        paused,
        blockedRed,
        nearOrOverQuota,
        supportUnreadTotal,
      },
      proactiveStatus: options.proactiveService?.getStatus() ?? {
        enabled: false,
        templateConfigured: false,
        templateName: null,
        templateLanguageCode: 'es_PE',
        inactiveDays: 3,
        cooldownDays: 5,
        sendHourPeru: 10,
      },
      ...metrics,
    });
  });

  app.get('/api/admin/users', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;

    const query = req.query as Record<string, string | undefined>;
    const q = (query.q ?? '').trim().toLowerCase();
    const statusFilter = query.status ?? '';
    const trafficFilter = query.trafficLight ?? '';
    const onlyOverQuota = query.overQuota === 'true';

    const rows = await options.store.listUsersWithProfiles();
    const limits = {
      basico: options.monthlyQuotaPlanBasico,
      familiar: options.monthlyQuotaPlanFamiliar,
      lead: options.leadMaxMessages,
    };

    let enriched = rows.map((row) => enrichUserQuota(row, limits));

    if (q) {
      enriched = enriched.filter(
        (u) =>
          u.fullName.toLowerCase().includes(q) ||
          (u.email ?? '').toLowerCase().includes(q) ||
          u.phoneNumber.toLowerCase().includes(q) ||
          (u.regionPeru ?? '').toLowerCase().includes(q)
      );
    }

    if (statusFilter) {
      if (statusFilter === 'ACTIVE_ALL') {
        enriched = enriched.filter((u) =>
          ['ONBOARDING', 'ACTIVO_FASE_1', 'ACTIVO_FASE_2', 'ACTIVO_FASE_3'].includes(u.status)
        );
      } else {
        enriched = enriched.filter((u) => u.status === statusFilter);
      }
    }

    if (trafficFilter) {
      enriched = enriched.filter((u) => u.trafficLight === trafficFilter);
    }

    if (onlyOverQuota) {
      enriched = enriched.filter((u) => u.isNearQuota || u.isOverQuota);
    }

    // Ordenar primero quienes exceden cuota para visibilidad inmediata
    enriched.sort((a, b) => b.usagePercent - a.usagePercent);

    return reply.code(200).send({ users: enriched });
  });

  app.patch('/api/admin/users/:id', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;

    const params = req.params as { id: string };
    const parsed = adminUserActionSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Acción administrativa inválida.' });
    }

    const existing = await options.store.getUserById(params.id);
    if (!existing) {
      return reply.code(404).send({ error: 'Usuario no encontrado.' });
    }

    const payload = parsed.data;
    const now = new Date();
    let updates: Partial<UserRecord> = {};
    let notifyText: string | null = null;

    if (payload.action === 'ACTIVATE_PLAN') {
      const expiresAt = new Date(now.getTime() + payload.days * 86_400_000).toISOString();
      const nextEvalAt = new Date(now.getTime() + 120 * 86_400_000).toISOString();
      const nextQuotaReset = new Date(now.getTime() + 30 * 86_400_000).toISOString();

      updates = {
        status: payload.initialStatus as UserStatus,
        plan_type: payload.planType as PlanType,
        subscription_status: 'ACTIVE',
        subscription_expires_at: expiresAt,
        phase_started_at: now.toISOString(),
        next_evaluation_at: nextEvalAt,
        monthly_message_count: 0,
        quota_reset_at: nextQuotaReset,
      };

      if (payload.notifyWhatsApp) {
        notifyText = `¡Bienvenido oficialmente a *BioVolt*, ${existing.full_name ?? ''}! 🎉\n\nTu acceso ya está activo. Escríbeme *"Listo para mi Día 1"* cuando quieras arrancar con tu Ficha Biológica personalizada.`;
      }
    } else if (payload.action === 'SET_PHASE') {
      updates = {
        status: payload.status as UserStatus,
        baseline_locked: payload.status !== 'ONBOARDING',
        phase_started_at: now.toISOString(),
      };
    } else if (payload.action === 'PAUSE') {
      updates = {
        status: 'PAUSADO',
        subscription_status: 'PAST_DUE',
      };
    } else if (payload.action === 'BLOCK_RED') {
      updates = {
        status: 'BLOQUEADO_ROJO',
        traffic_light: 'ROJO',
      };
    } else if (payload.action === 'UNBLOCK') {
      updates = {
        status: payload.status as UserStatus,
        traffic_light: payload.trafficLight as TrafficLight,
      };
    } else if (payload.action === 'RESET_QUOTA') {
      const nextQuotaReset = new Date(now.getTime() + 30 * 86_400_000).toISOString();
      updates = {
        monthly_message_count: 0,
        lead_message_count: 0,
        quota_reset_at: nextQuotaReset,
      };
    } else if (payload.action === 'SET_PASSWORD') {
      updates = {
        password_hash: hashPassword(payload.newPassword),
      };
    } else if (payload.action === 'CHANGE_PHONE') {
      const normalized = normalizePeruPhoneNumber(payload.newPhoneNumber);
      if (normalized.length < 10 || normalized.length > 15) {
        return reply
          .code(400)
          .send({ error: 'Ingresa un número de WhatsApp válido (ej. 987654321 o 51987654321).' });
      }
      if (options.store.findUserByPhone) {
        const collision = await options.store.findUserByPhone(normalized);
        if (collision && collision.id !== existing.id) {
          return reply
            .code(409)
            .send({ error: 'Ese número ya pertenece a otro usuario registrado.' });
        }
      }
      updates = {
        phone_number: normalized,
      };
    }

    const updated = await options.store.updateUserFields(existing.id, updates);

    // Sincronizar grupo familiar si se activó en PLAN_FAMILIAR o se pausó un titular
    if (options.familyService) {
      try {
        if (payload.action === 'ACTIVATE_PLAN' && payload.planType === 'PLAN_FAMILIAR') {
          await options.familyService.activateOrRenewFamilyGroupForOwner({
            ownerUserId: existing.id,
            durationDays: payload.days,
          });
        } else if (payload.action === 'PAUSE') {
          await options.familyService.pauseFamilyGroupForOwner(existing.id);
        }
      } catch (err) {
        req.log.error({ err, userId: existing.id }, 'Error sincronizando grupo familiar desde Admin');
      }
    }
    const sanitizedDetails =
      payload.action === 'SET_PASSWORD'
        ? { passwordReset: true }
        : { previousStatus: existing.status, newStatus: updated.status, updates };
    await options.store.logAdminAction(existing.id, payload.action, sanitizedDetails);

    let whatsappNotified = false;
    if (notifyText) {
      try {
        await options.whatsappProvider.sendTextMessage(existing.phone_number, notifyText);
        whatsappNotified = true;
      } catch (err) {
        req.log.error({ err, userId: existing.id }, 'No se pudo enviar aviso WhatsApp de alta');
      }
    }

    return reply.code(200).send({
      ok: true,
      user: updated,
      whatsappNotified,
    });
  });

  app.delete('/api/admin/users/:id', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;

    const params = req.params as { id: string };
    const existing = await options.store.getUserById(params.id);
    if (!existing) {
      return reply.code(404).send({ error: 'Usuario no encontrado.' });
    }

    await options.store.deleteUserById(existing.id);
    await options.store.logAdminAction(null, 'DELETE_USER', {
      deletedUserId: existing.id,
      previousStatus: existing.status,
    });

    return reply.code(200).send({ ok: true, deletedId: existing.id });
  });

  // Envío manual de avisos / novedades vía plantilla general Meta (biovolt_aviso_general)
  const adminProactiveSendSchema = z.object({
    target: z.enum(['ALL_ACTIVE', 'USER']),
    userId: z.string().optional(),
    message: z.string().min(5, 'Escribe un mensaje de al menos 5 caracteres').max(650),
  });

  app.post('/api/admin/proactive/send', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;

    if (!options.proactiveService) {
      return reply.code(503).send({ error: 'Servicio proactivo no disponible.' });
    }

    const parsed = adminProactiveSendSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Datos de envío inválidos.' });
    }

    try {
      const result = await options.proactiveService.sendAdminNotice({
        target: parsed.data.target,
        userId: parsed.data.userId,
        message: parsed.data.message,
      });

      await options.store.logAdminAction(
        parsed.data.target === 'USER' ? (parsed.data.userId ?? null) : null,
        parsed.data.target === 'USER' ? 'PROACTIVE_SINGLE' : 'PROACTIVE_BROADCAST',
        {
          targetCount: result.targetCount,
          sentCount: result.sentCount,
          failedCount: result.failedCount,
        }
      );

      return reply.code(200).send({ ok: true, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo enviar el aviso.';
      return reply.code(400).send({ error: message });
    }
  });

  // Previsualizar o disparar manualmente el seguimiento por inactividad (+3 días)
  const adminRunInactivitySchema = z.object({
    dryRun: z.boolean().default(true),
  });

  app.post(
    '/api/admin/proactive/run-inactivity',
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!requireAdminSession(req, reply, options.sessionSecret)) return;

      if (!options.proactiveService) {
        return reply.code(503).send({ error: 'Servicio proactivo no disponible.' });
      }

      const parsed = adminRunInactivitySchema.safeParse(extractJsonBody(req) ?? {});
      const dryRun = parsed.success ? parsed.data.dryRun : true;

      try {
        const result = await options.proactiveService.runInactivityCycle({
          dryRun,
          forceIgnoreEnabled: !dryRun,
          forceIgnoreHourWindow: true,
        });

        if (!dryRun && result.skippedReason) {
          return reply.code(400).send({ error: result.skippedReason, ...result });
        }

        if (!dryRun) {
          await options.store.logAdminAction(null, 'PROACTIVE_INACTIVITY_MANUAL_RUN', {
            candidatesFound: result.candidatesFound,
            sentCount: result.sentCount,
            failedCount: result.failedCount,
          });
        }

        return reply.code(200).send({ ok: true, ...result });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Error consultando inactividad de usuarios.';
        return reply.code(500).send({ error: message });
      }
    }
  );

  // Gestión Admin de Grupos Familiares (SOLO control de pagos/titular — CERO datos clínicos ni chats)
  app.get('/api/admin/family-groups', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;
    if (!options.familyService) {
      return reply.code(200).send({ groups: [] });
    }
    try {
      const groups = await options.familyService.listAllFamilyGroupsForAdmin();
      return reply.code(200).send({ groups });
    } catch {
      return reply.code(200).send({ groups: [] });
    }
  });

  const transferOwnerSchema = z.object({
    newOwnerUserId: z.string().min(1, 'Selecciona el nuevo titular'),
    removePreviousOwner: z.boolean().default(false),
  });

  app.post(
    '/api/admin/family-groups/:groupId/transfer-owner',
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!requireAdminSession(req, reply, options.sessionSecret)) return;
      if (!options.familyService) {
        return reply.code(503).send({ error: 'Servicio de Plan Familiar no disponible.' });
      }

      const params = req.params as { groupId: string };
      const parsed = transferOwnerSchema.safeParse(extractJsonBody(req));
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Datos de transferencia inválidos.' });
      }

      try {
        const result = await options.familyService.transferGroupOwnership({
          groupId: params.groupId,
          newOwnerUserId: parsed.data.newOwnerUserId,
          removePreviousOwner: parsed.data.removePreviousOwner,
        });

        await options.store.logAdminAction(parsed.data.newOwnerUserId, 'TRANSFER_FAMILY_OWNER', {
          groupId: params.groupId,
          previousOwnerUserId: result.previousOwnerUserId,
          newOwnerUserId: result.newOwnerUserId,
          removePreviousOwner: parsed.data.removePreviousOwner,
        });

        return reply.code(200).send({
          ok: true,
          message:
            'Titularidad de pagos transferida correctamente. El historial privado de cada integrante permanece aislado.',
          ...result,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo transferir la titularidad.';
        return reply.code(400).send({ error: msg });
      }
    }
  );

  // Chat de Soporte desde Panel Admin (ver hilos de usuarios y responder)
  app.get('/api/admin/support/threads', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;
    if (!options.supportChatStore) {
      return reply.code(200).send({ threads: [] });
    }
    try {
      const threads = await options.supportChatStore.listThreadsForAdmin();
      return reply.code(200).send({ threads });
    } catch {
      return reply.code(200).send({ threads: [] });
    }
  });

  async function resolveAdminUserContext(userId: string): Promise<AdminUserRow | null> {
    if (options.store.getUserContextForAdmin) {
      return options.store.getUserContextForAdmin(userId);
    }
    const all = await options.store.listUsersWithProfiles();
    return all.find((r) => r.user.id === userId) ?? null;
  }

  app.get(
    '/api/admin/support/threads/:userId',
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!requireAdminSession(req, reply, options.sessionSecret)) return;
      if (!options.supportChatStore) {
        return reply.code(200).send({ messages: [], context: null });
      }
      const params = req.params as { userId: string };
      try {
        const [messages, userRow] = await Promise.all([
          options.supportChatStore.getThreadMessagesForAdmin(params.userId),
          resolveAdminUserContext(params.userId),
        ]);
        await options.supportChatStore.markUserMessagesReadByAdmin(params.userId);

        const limits = {
          basico: options.monthlyQuotaPlanBasico,
          familiar: options.monthlyQuotaPlanFamiliar,
          lead: options.leadMaxMessages,
        };
        const enriched = userRow ? enrichUserQuota(userRow, limits) : null;

        return reply.code(200).send({
          messages,
          context: enriched
            ? {
                fullName: enriched.fullName,
                status: enriched.status,
                trafficLight: enriched.trafficLight,
                planType: enriched.planType,
                subscriptionStatus: enriched.subscriptionStatus,
                inactiveDays: enriched.inactiveDays,
                neverChatted: enriched.neverChatted,
                currentGoals: enriched.currentGoals,
                cookingMode: enriched.cookingMode,
                baselineConditions: enriched.baselineConditions,
                conversationSummary: enriched.conversationSummary,
                aiIntakeSummary: enriched.aiIntakeSummary,
                learningProgress: enriched.learningProgress,
              }
            : null,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error cargando conversación.';
        return reply.code(500).send({ error: msg });
      }
    }
  );

  // Etapa 1: Sugerencia de mensaje / respuesta con IA (borrador supervisado por el Admin)
  const adminAiSuggestSchema = z.object({
    mode: z.enum(['PROACTIVE', 'SUPPORT']),
    userId: z.string().min(1, 'Selecciona un usuario'),
    adminHint: z.string().trim().max(300).optional(),
  });

  app.post(
    '/api/admin/ai/suggest-message',
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!requireAdminSession(req, reply, options.sessionSecret)) return;

      const parsed = adminAiSuggestSchema.safeParse(extractJsonBody(req));
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Solicitud de sugerencia inválida.' });
      }

      const userRow = await resolveAdminUserContext(parsed.data.userId);
      if (!userRow) {
        return reply.code(404).send({ error: 'Usuario no encontrado.' });
      }

      const limits = {
        basico: options.monthlyQuotaPlanBasico,
        familiar: options.monthlyQuotaPlanFamiliar,
        lead: options.leadMaxMessages,
      };
      const enriched = enrichUserQuota(userRow, limits);

      const recentSupportMessages =
        parsed.data.mode === 'SUPPORT' && options.supportChatStore
          ? await options.supportChatStore.getThreadMessagesForAdmin(parsed.data.userId)
          : [];

      const result = await generateAdminMessageSuggestion({
        mode: parsed.data.mode,
        context: {
          fullName: enriched.fullName,
          status: enriched.status,
          trafficLight: enriched.trafficLight,
          planType: enriched.planType,
          subscriptionStatus: enriched.subscriptionStatus,
          inactiveDays: enriched.inactiveDays,
          neverChatted: enriched.neverChatted,
          currentGoals: enriched.currentGoals,
          cookingMode: enriched.cookingMode,
          baselineConditions: enriched.baselineConditions,
          conversationSummary: enriched.conversationSummary,
          aiIntakeSummary: enriched.aiIntakeSummary,
        },
        recentSupportMessages,
        adminHint: parsed.data.adminHint,
        llmClient: options.llmClient,
      });

      return reply.code(200).send({
        ok: true,
        suggestion: result.suggestion,
        source: result.source,
        summaryUsed: enriched.conversationSummary ?? enriched.aiIntakeSummary ?? null,
      });
    }
  );

  const adminSupportReplySchema = z.object({
    message: z.string().trim().min(1, 'Escribe una respuesta').max(1500),
  });

  app.post(
    '/api/admin/support/threads/:userId/reply',
    async (req: FastifyRequest, reply: FastifyReply) => {
      if (!requireAdminSession(req, reply, options.sessionSecret)) return;
      if (!options.supportChatStore) {
        return reply.code(503).send({ error: 'Chat de soporte no disponible.' });
      }

      const params = req.params as { userId: string };
      const parsed = adminSupportReplySchema.safeParse(extractJsonBody(req));
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Respuesta inválida.' });
      }

      const user = await options.store.getUserById(params.userId);
      if (!user) {
        return reply.code(404).send({ error: 'Usuario no encontrado.' });
      }

      try {
        const saved = await options.supportChatStore.sendAdminReply(
          params.userId,
          parsed.data.message
        );
        await options.store.logAdminAction(params.userId, 'SUPPORT_REPLY', {
          messageId: saved.id,
        });
        return reply.code(201).send({ ok: true, message: saved });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo enviar la respuesta.';
        return reply.code(500).send({ error: msg });
      }
    }
  );

  // Gestión de cuentas individuales de Asesoras (SOLO Super Admin)
  const createAdvisorSchema = z.object({
    fullName: z.string().trim().min(2, 'Ingresa el nombre de la asesora').max(120),
    email: z.string().trim().email('Correo electrónico inválido').max(160),
    password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres').max(72),
    whatsappNumber: z.string().trim().max(24).optional().nullable(),
  });

  const updateAdvisorSchema = z.object({
    active: z.boolean().optional(),
    fullName: z.string().trim().min(2).max(120).optional(),
    whatsappNumber: z.string().trim().max(24).optional().nullable(),
    newPassword: z.string().min(6, 'Mínimo 6 caracteres').max(72).optional(),
  });

  app.get('/api/admin/advisors', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;
    if (!options.advisorStore) {
      return reply.code(200).send({ advisors: [] });
    }
    try {
      const advisors = await options.advisorStore.listAdvisors();
      return reply.code(200).send({ advisors });
    } catch {
      return reply.code(200).send({ advisors: [] });
    }
  });

  app.post('/api/admin/advisors', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;
    if (!options.advisorStore) {
      return reply.code(503).send({ error: 'Módulo de asesoras no disponible.' });
    }

    const parsed = createAdvisorSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Datos de asesora inválidos.' });
    }

    try {
      const created = await options.advisorStore.createAdvisor({
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        passwordHash: hashPassword(parsed.data.password),
        whatsappNumber: parsed.data.whatsappNumber ?? null,
      });
      await options.store.logAdminAction(null, 'CREATE_ADVISOR', {
        advisorId: created.id,
        email: created.email,
      });
      return reply.code(201).send({ ok: true, advisor: created });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo crear la asesora.';
      return reply.code(400).send({ error: msg });
    }
  });

  app.patch('/api/admin/advisors/:id', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!requireAdminSession(req, reply, options.sessionSecret)) return;
    if (!options.advisorStore) {
      return reply.code(503).send({ error: 'Módulo de asesoras no disponible.' });
    }

    const params = req.params as { id: string };
    const parsed = updateAdvisorSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Datos inválidos.' });
    }

    try {
      const updated = await options.advisorStore.updateAdvisor(params.id, {
        active: parsed.data.active,
        fullName: parsed.data.fullName,
        whatsappNumber: parsed.data.whatsappNumber,
        passwordHash: parsed.data.newPassword ? hashPassword(parsed.data.newPassword) : undefined,
      });
      await options.store.logAdminAction(null, 'UPDATE_ADVISOR', {
        advisorId: updated.id,
        active: updated.active,
        passwordChanged: Boolean(parsed.data.newPassword),
      });
      return reply.code(200).send({ ok: true, advisor: updated });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo actualizar la asesora.';
      return reply.code(400).send({ error: msg });
    }
  });
}
