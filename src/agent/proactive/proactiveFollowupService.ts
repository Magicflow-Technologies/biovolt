import type { AppSupabaseClient } from '../../db/supabaseClient.js';
import type { TrafficLight, UserStatus } from '../../db/types.js';
import type { WhatsAppProvider } from '../../whatsapp/types.js';

export type ProactiveTriggerType = 'INACTIVITY_3D' | 'ADMIN_BROADCAST' | 'ADMIN_SINGLE';

export interface ProactiveCandidateUser {
  id: string;
  phoneNumber: string;
  fullName: string | null;
  status: UserStatus;
  trafficLight: TrafficLight;
  subscriptionStatus: string;
  subscriptionExpiresAt: string | null;
  createdAt: string;
  lastProactiveSentAt: string | null;
  lastUserMessageAt: string | null;
  conversationSummary: string | null;
  currentGoals: string | null;
}

export interface ProactiveLogEntry {
  userId: string;
  phoneNumber: string;
  triggerType: ProactiveTriggerType;
  templateName: string;
  messageBody: string;
  status: 'SENT' | 'FAILED';
  errorMessage?: string | null;
}

export interface ProactiveStore {
  listEligibleActiveUsers(): Promise<ProactiveCandidateUser[]>;
  getUserForProactive(userId: string): Promise<ProactiveCandidateUser | null>;
  markProactiveSent(userId: string, sentAtIso: string): Promise<void>;
  saveAssistantProactiveMessage(userId: string, content: string): Promise<void>;
  recordProactiveLog(entry: ProactiveLogEntry): Promise<void>;
}

const ACTIVE_ELIGIBLE_STATUSES: UserStatus[] = [
  'ONBOARDING',
  'ACTIVO_FASE_1',
  'ACTIVO_FASE_2',
  'ACTIVO_FASE_3',
];

/**
 * Meta Cloud API rechaza parámetros de plantilla que contengan saltos de línea (\n, \r),
 * tabulaciones (\t) o más de 4 espacios consecutivos. Esta función limpia y recorta el texto.
 */
export function sanitizeMetaTemplateParam(raw: string, maxLength = 650): string {
  const collapsed = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (collapsed.length <= maxLength) {
    return collapsed;
  }
  return `${collapsed.slice(0, maxLength - 1).trimEnd()}…`;
}

export function extractFirstName(fullName: string | null | undefined): string {
  const clean = sanitizeMetaTemplateParam(fullName ?? '', 40);
  if (!clean) return 'Hola';
  return clean.split(' ')[0] ?? clean;
}

/**
 * Construye el parámetro {{2}} para `biovolt_aviso_general` cuando un usuario activo
 * lleva N días sin escribir, retomando el punto guardado en `conversation_summary`.
 */
export function buildInactivityFollowupMessage(input: {
  status: UserStatus;
  conversationSummary: string | null;
  currentGoals: string | null;
  inactiveDays: number;
}): string {
  const days = Math.max(1, Math.floor(input.inactiveDays));
  const summary = sanitizeMetaTemplateParam(input.conversationSummary ?? '', 340);

  if (summary.length >= 12) {
    return sanitizeMetaTemplateParam(
      `Pasaron ${days} días desde nuestra última conversación. La última vez quedamos en: ${summary} ¿Cómo te ha ido con eso?`
    );
  }

  if (input.status === 'ONBOARDING') {
    return sanitizeMetaTemplateParam(
      `Pasaron ${days} días desde que iniciamos tu ficha biológica. Solo nos falta completar un paso corto para dejarte listo tu plan de comidas diarias.`
    );
  }

  const goal = sanitizeMetaTemplateParam(input.currentGoals ?? '', 120);
  if (goal) {
    return sanitizeMetaTemplateParam(
      `Pasaron ${days} días desde nuestra última conversación y quería saber cómo vas avanzando hacia tu meta (${goal}) con tus comidas y tu hidratación diaria.`
    );
  }

  return sanitizeMetaTemplateParam(
    `Pasaron ${days} días desde nuestra última conversación y quería saber cómo te has sentido con tus comidas, tu hidratación y tu descanso esta semana.`
  );
}

/**
 * Calcula la hora local actual en Perú (UTC-5, sin horario de verano).
 */
export function getPeruHour(date: Date): number {
  const utcHours = date.getUTCHours();
  return (utcHours - 5 + 24) % 24;
}

export class SupabaseProactiveStore implements ProactiveStore {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async listEligibleActiveUsers(): Promise<ProactiveCandidateUser[]> {
    const [usersRes, profilesRes, messagesRes] = await Promise.all([
      this.supabase
        .from('users')
        .select(
          'id, phone_number, full_name, status, traffic_light, subscription_status, subscription_expires_at, created_at, last_proactive_sent_at'
        )
        .in('status', ACTIVE_ELIGIBLE_STATUSES)
        .eq('subscription_status', 'ACTIVE')
        .neq('traffic_light', 'ROJO'),
      this.supabase
        .from('biological_profiles')
        .select('user_id, conversation_summary, current_goals'),
      this.supabase
        .from('conversation_messages')
        .select('user_id, created_at')
        .eq('role', 'user')
        .order('created_at', { ascending: false })
        .limit(2000),
    ]);

    if (usersRes.error) {
      throw new Error(`Error listando usuarios para seguimiento proactivo: ${usersRes.error.message}`);
    }
    if (profilesRes.error) {
      throw new Error(`Error leyendo perfiles proactivos: ${profilesRes.error.message}`);
    }
    if (messagesRes.error) {
      throw new Error(`Error leyendo últimos mensajes de usuarios: ${messagesRes.error.message}`);
    }

    const profileMap = new Map<
      string,
      { conversation_summary: string | null; current_goals: string | null }
    >();
    for (const p of profilesRes.data ?? []) {
      profileMap.set(String(p.user_id), {
        conversation_summary: (p.conversation_summary as string | null) ?? null,
        current_goals: (p.current_goals as string | null) ?? null,
      });
    }

    const lastMsgMap = new Map<string, string>();
    for (const m of messagesRes.data ?? []) {
      const uid = String(m.user_id);
      if (!lastMsgMap.has(uid) && m.created_at) {
        lastMsgMap.set(uid, String(m.created_at));
      }
    }

    return (usersRes.data ?? []).map((u) => {
      const profile = profileMap.get(String(u.id));
      return {
        id: String(u.id),
        phoneNumber: String(u.phone_number),
        fullName: (u.full_name as string | null) ?? null,
        status: u.status as UserStatus,
        trafficLight: u.traffic_light as TrafficLight,
        subscriptionStatus: String(u.subscription_status),
        subscriptionExpiresAt: (u.subscription_expires_at as string | null) ?? null,
        createdAt: String(u.created_at),
        lastProactiveSentAt: (u.last_proactive_sent_at as string | null) ?? null,
        lastUserMessageAt: lastMsgMap.get(String(u.id)) ?? null,
        conversationSummary: profile?.conversation_summary ?? null,
        currentGoals: profile?.current_goals ?? null,
      };
    });
  }

  async getUserForProactive(userId: string): Promise<ProactiveCandidateUser | null> {
    const [userRes, profileRes, msgRes] = await Promise.all([
      this.supabase
        .from('users')
        .select(
          'id, phone_number, full_name, status, traffic_light, subscription_status, subscription_expires_at, created_at, last_proactive_sent_at'
        )
        .eq('id', userId)
        .maybeSingle(),
      this.supabase
        .from('biological_profiles')
        .select('conversation_summary, current_goals')
        .eq('user_id', userId)
        .maybeSingle(),
      this.supabase
        .from('conversation_messages')
        .select('created_at')
        .eq('user_id', userId)
        .eq('role', 'user')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (userRes.error) {
      throw new Error(`Error consultando usuario para aviso proactivo: ${userRes.error.message}`);
    }
    if (!userRes.data) return null;

    const u = userRes.data;
    return {
      id: String(u.id),
      phoneNumber: String(u.phone_number),
      fullName: (u.full_name as string | null) ?? null,
      status: u.status as UserStatus,
      trafficLight: u.traffic_light as TrafficLight,
      subscriptionStatus: String(u.subscription_status),
      subscriptionExpiresAt: (u.subscription_expires_at as string | null) ?? null,
      createdAt: String(u.created_at),
      lastProactiveSentAt: (u.last_proactive_sent_at as string | null) ?? null,
      lastUserMessageAt: (msgRes.data?.created_at as string | null) ?? null,
      conversationSummary: (profileRes.data?.conversation_summary as string | null) ?? null,
      currentGoals: (profileRes.data?.current_goals as string | null) ?? null,
    };
  }

  async markProactiveSent(userId: string, sentAtIso: string): Promise<void> {
    const { error } = await this.supabase
      .from('users')
      .update({ last_proactive_sent_at: sentAtIso })
      .eq('id', userId);
    if (error) {
      throw new Error(`Error actualizando last_proactive_sent_at: ${error.message}`);
    }
  }

  async saveAssistantProactiveMessage(userId: string, content: string): Promise<void> {
    const { error } = await this.supabase.from('conversation_messages').insert({
      user_id: userId,
      role: 'assistant',
      content,
      media_type: 'text',
      wa_message_id: null,
    });
    if (error) {
      throw new Error(`Error guardando mensaje proactivo en historial: ${error.message}`);
    }
  }

  async recordProactiveLog(entry: ProactiveLogEntry): Promise<void> {
    const { error } = await this.supabase.from('proactive_messages_log').insert({
      user_id: entry.userId,
      phone_number: entry.phoneNumber,
      trigger_type: entry.triggerType,
      template_name: entry.templateName,
      message_body: entry.messageBody,
      status: entry.status,
      error_message: entry.errorMessage ?? null,
    });
    if (error) {
      throw new Error(`Error guardando proactive_messages_log: ${error.message}`);
    }
  }
}

export interface ProactiveServiceConfig {
  enabled: boolean;
  templateName: string;
  templateLanguageCode: string;
  inactiveDays: number;
  cooldownDays: number;
  sendHourPeru: number;
  checkIntervalMinutes: number;
}

export interface ProactiveCandidatePreview {
  userId: string;
  fullName: string;
  phoneNumber: string;
  status: UserStatus;
  inactiveDays: number;
  messagePreview: string;
}

export interface ProactiveRunResult {
  skippedReason?: string;
  dryRun: boolean;
  candidatesFound: number;
  sentCount: number;
  failedCount: number;
  candidates: ProactiveCandidatePreview[];
}

export interface AdminNoticeResult {
  targetCount: number;
  sentCount: number;
  failedCount: number;
  errors: Array<{ userId: string; phoneNumber: string; error: string }>;
}

export class ProactiveFollowupService {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  constructor(
    private readonly store: ProactiveStore,
    private readonly whatsappProvider: Pick<WhatsAppProvider, 'sendTextMessage' | 'sendTemplateMessage'>,
    private readonly config: ProactiveServiceConfig,
    private readonly logger?: { info: (obj: unknown, msg?: string) => void; error: (obj: unknown, msg?: string) => void }
  ) {}

  getStatus() {
    const templateName = this.config.templateName.trim();
    return {
      enabled: this.config.enabled,
      templateConfigured: templateName.length > 0,
      templateName: templateName || null,
      templateLanguageCode: this.config.templateLanguageCode,
      inactiveDays: this.config.inactiveDays,
      cooldownDays: this.config.cooldownDays,
      sendHourPeru: this.config.sendHourPeru,
    };
  }

  /**
   * Evalúa qué usuarios activos cumplen la regla de inactividad (>= inactiveDays)
   * respetando el cooldown mínimo (>= cooldownDays) y excluyendo ROJO / expirados.
   */
  async findInactivityCandidates(now = new Date()): Promise<
    Array<{ user: ProactiveCandidateUser; inactiveDays: number; bodyText: string }>
  > {
    const users = await this.store.listEligibleActiveUsers();
    const nowMs = now.getTime();
    const inactiveThresholdMs = this.config.inactiveDays * 86_400_000;
    const cooldownThresholdMs = this.config.cooldownDays * 86_400_000;

    const results: Array<{
      user: ProactiveCandidateUser;
      inactiveDays: number;
      bodyText: string;
    }> = [];

    for (const user of users) {
      if (user.trafficLight === 'ROJO') continue;
      if (user.subscriptionStatus !== 'ACTIVE') continue;
      if (!ACTIVE_ELIGIBLE_STATUSES.includes(user.status)) continue;

      if (user.subscriptionExpiresAt) {
        const expMs = Date.parse(user.subscriptionExpiresAt);
        if (!Number.isNaN(expMs) && expMs < nowMs) continue;
      }

      if (user.lastProactiveSentAt) {
        const lastProactiveMs = Date.parse(user.lastProactiveSentAt);
        if (!Number.isNaN(lastProactiveMs) && nowMs - lastProactiveMs < cooldownThresholdMs) {
          continue;
        }
      }

      const referenceIso = user.lastUserMessageAt ?? user.createdAt;
      const referenceMs = Date.parse(referenceIso);
      if (Number.isNaN(referenceMs)) continue;

      const diffMs = nowMs - referenceMs;
      if (diffMs < inactiveThresholdMs) continue;

      const inactiveDays = Math.floor(diffMs / 86_400_000);
      const bodyText = buildInactivityFollowupMessage({
        status: user.status,
        conversationSummary: user.conversationSummary,
        currentGoals: user.currentGoals,
        inactiveDays,
      });

      results.push({ user, inactiveDays, bodyText });
    }

    return results;
  }

  async runInactivityCycle(options?: {
    now?: Date;
    dryRun?: boolean;
    forceIgnoreEnabled?: boolean;
    forceIgnoreHourWindow?: boolean;
  }): Promise<ProactiveRunResult> {
    const now = options?.now ?? new Date();
    const dryRun = Boolean(options?.dryRun);
    const templateName = this.config.templateName.trim();

    if (!dryRun && !options?.forceIgnoreEnabled && !this.config.enabled) {
      return {
        skippedReason: 'PROACTIVE_FOLLOWUP_ENABLED=false',
        dryRun,
        candidatesFound: 0,
        sentCount: 0,
        failedCount: 0,
        candidates: [],
      };
    }

    if (!dryRun && (!templateName || !this.whatsappProvider.sendTemplateMessage)) {
      return {
        skippedReason: 'META_WA_TEMPLATE_GENERAL no configurado',
        dryRun,
        candidatesFound: 0,
        sentCount: 0,
        failedCount: 0,
        candidates: [],
      };
    }

    // Ventana horaria respetuosa en Perú (entre PROACTIVE_SEND_HOUR_PERU y 20:00)
    if (!dryRun && !options?.forceIgnoreHourWindow) {
      const peruHour = getPeruHour(now);
      if (peruHour < this.config.sendHourPeru || peruHour >= 20) {
        return {
          skippedReason: `Fuera de horario permitido en Perú (${peruHour}:00)`,
          dryRun,
          candidatesFound: 0,
          sentCount: 0,
          failedCount: 0,
          candidates: [],
        };
      }
    }

    const due = await this.findInactivityCandidates(now);
    const previews: ProactiveCandidatePreview[] = due.map((item) => ({
      userId: item.user.id,
      fullName: item.user.fullName ?? 'Sin nombre',
      phoneNumber: item.user.phoneNumber,
      status: item.user.status,
      inactiveDays: item.inactiveDays,
      messagePreview: item.bodyText,
    }));

    if (dryRun) {
      return {
        dryRun: true,
        candidatesFound: due.length,
        sentCount: 0,
        failedCount: 0,
        candidates: previews,
      };
    }

    let sentCount = 0;
    let failedCount = 0;

    for (const item of due) {
      const firstName = extractFirstName(item.user.fullName);
      const sentAtIso = new Date().toISOString();
      try {
        await this.whatsappProvider.sendTemplateMessage(item.user.phoneNumber, {
          templateName,
          languageCode: this.config.templateLanguageCode,
          bodyParams: [firstName, item.bodyText],
        });
        sentCount += 1;
        await this.store.markProactiveSent(item.user.id, sentAtIso);
        await this.store.saveAssistantProactiveMessage(
          item.user.id,
          `[Seguimiento proactivo automático] ${item.bodyText}`
        );
        await this.store.recordProactiveLog({
          userId: item.user.id,
          phoneNumber: item.user.phoneNumber,
          triggerType: 'INACTIVITY_3D',
          templateName,
          messageBody: item.bodyText,
          status: 'SENT',
        });
      } catch (err) {
        failedCount += 1;
        const errMsg = err instanceof Error ? err.message : String(err);
        this.logger?.error(
          { err, userId: item.user.id },
          'Error enviando seguimiento proactivo por plantilla Meta'
        );
        try {
          await this.store.recordProactiveLog({
            userId: item.user.id,
            phoneNumber: item.user.phoneNumber,
            triggerType: 'INACTIVITY_3D',
            templateName,
            messageBody: item.bodyText,
            status: 'FAILED',
            errorMessage: errMsg,
          });
        } catch {
          // evitar que un fallo de logging detenga el ciclo
        }
      }
    }

    return {
      dryRun: false,
      candidatesFound: due.length,
      sentCount,
      failedCount,
      candidates: previews,
    };
  }

  /**
   * Envía un aviso o novedad general desde el Panel Admin usando `biovolt_aviso_general`
   * a un usuario específico o a todos los clientes activos (nunca ROJO en masivos).
   */
  async sendAdminNotice(input: {
    target: 'ALL_ACTIVE' | 'USER';
    userId?: string;
    message: string;
  }): Promise<AdminNoticeResult> {
    const templateName = this.config.templateName.trim();
    if (!templateName || !this.whatsappProvider.sendTemplateMessage) {
      throw new Error(
        'La plantilla general aún no está activada. Configura META_WA_TEMPLATE_GENERAL=biovolt_aviso_general en el .env cuando Meta la apruebe.'
      );
    }

    const cleanMessage = sanitizeMetaTemplateParam(input.message, 650);
    if (cleanMessage.length < 5) {
      throw new Error('Escribe un mensaje de al menos 5 caracteres.');
    }

    let recipients: ProactiveCandidateUser[] = [];
    if (input.target === 'USER') {
      if (!input.userId) {
        throw new Error('Selecciona un usuario destinatario.');
      }
      const user = await this.store.getUserForProactive(input.userId);
      if (!user) {
        throw new Error('Usuario destinatario no encontrado.');
      }
      recipients = [user];
    } else {
      const activeUsers = await this.store.listEligibleActiveUsers();
      const nowMs = Date.now();
      recipients = activeUsers.filter((u) => {
        if (u.trafficLight === 'ROJO') return false;
        if (u.subscriptionStatus !== 'ACTIVE') return false;
        if (u.subscriptionExpiresAt) {
          const expMs = Date.parse(u.subscriptionExpiresAt);
          if (!Number.isNaN(expMs) && expMs < nowMs) return false;
        }
        return true;
      });
    }

    let sentCount = 0;
    let failedCount = 0;
    const errors: Array<{ userId: string; phoneNumber: string; error: string }> = [];
    const triggerType: ProactiveTriggerType =
      input.target === 'USER' ? 'ADMIN_SINGLE' : 'ADMIN_BROADCAST';

    for (const recipient of recipients) {
      const firstName = extractFirstName(recipient.fullName);
      const sentAtIso = new Date().toISOString();
      try {
        await this.whatsappProvider.sendTemplateMessage(recipient.phoneNumber, {
          templateName,
          languageCode: this.config.templateLanguageCode,
          bodyParams: [firstName, cleanMessage],
        });
        sentCount += 1;
        await this.store.markProactiveSent(recipient.id, sentAtIso);
        await this.store.saveAssistantProactiveMessage(
          recipient.id,
          `[Aviso BioVolt] ${cleanMessage}`
        );
        await this.store.recordProactiveLog({
          userId: recipient.id,
          phoneNumber: recipient.phoneNumber,
          triggerType,
          templateName,
          messageBody: cleanMessage,
          status: 'SENT',
        });
      } catch (err) {
        failedCount += 1;
        const errMsg = err instanceof Error ? err.message : String(err);
        errors.push({
          userId: recipient.id,
          phoneNumber: recipient.phoneNumber,
          error: errMsg,
        });
        try {
          await this.store.recordProactiveLog({
            userId: recipient.id,
            phoneNumber: recipient.phoneNumber,
            triggerType,
            templateName,
            messageBody: cleanMessage,
            status: 'FAILED',
            errorMessage: errMsg,
          });
        } catch {
          // noop
        }
      }
    }

    return {
      targetCount: recipients.length,
      sentCount,
      failedCount,
      errors,
    };
  }

  /**
   * Inicia el verificador periódico SOLO si PROACTIVE_FOLLOWUP_ENABLED=true y hay plantilla.
   * Si está apagado, no programa ningún timer ni hace consultas a la BD.
   */
  startScheduler(): void {
    this.stopScheduler();
    if (!this.config.enabled || !this.config.templateName.trim()) {
      this.logger?.info(
        {
          enabled: this.config.enabled,
          templateConfigured: this.config.templateName.trim().length > 0,
        },
        'Seguimiento proactivo automático desactivado (listo para activar por .env)'
      );
      return;
    }

    const intervalMs = Math.max(5, this.config.checkIntervalMinutes) * 60_000;
    const tick = async () => {
      if (this.isRunning) return;
      this.isRunning = true;
      try {
        const res = await this.runInactivityCycle();
        if (res.sentCount > 0 || res.failedCount > 0) {
          this.logger?.info(
            { sentCount: res.sentCount, failedCount: res.failedCount },
            'Ciclo de seguimiento proactivo completado'
          );
        }
      } catch (err) {
        this.logger?.error({ err }, 'Error ejecutando ciclo de seguimiento proactivo');
      } finally {
        this.isRunning = false;
      }
    };

    this.timer = setInterval(() => {
      void tick();
    }, intervalMs);
    this.timer.unref();
    this.logger?.info(
      {
        inactiveDays: this.config.inactiveDays,
        cooldownDays: this.config.cooldownDays,
        sendHourPeru: this.config.sendHourPeru,
        checkIntervalMinutes: this.config.checkIntervalMinutes,
      },
      'Scheduler de seguimiento proactivo iniciado'
    );
  }

  stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
