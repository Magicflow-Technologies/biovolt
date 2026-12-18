import { randomUUID } from 'node:crypto';
import path from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import {
  toPublicAdvisor,
  type AdvisorQueueClient,
  type AdvisorRecord,
  type AdvisorStore,
} from '../src/advisors/advisorStore.js';
import { evaluateClinicalGuardrails } from '../src/agent/guardrails/clinicalGuardrails.js';
import { SkillLoader } from '../src/agent/loader/skillLoader.js';
import { buildContextCachedMessages } from '../src/agent/promptBuilder/contextCacheBuilder.js';
import type { BiologicalProfileRecord, UserRecord } from '../src/db/types.js';
import type { SupportChatStore, SupportMessageRecord } from '../src/support/supportChatStore.js';
import { registerAdminRoutes, type AdminStore } from '../src/web/adminRoutes.js';
import { registerAdvisorRoutes } from '../src/web/advisorRoutes.js';
import { ADMIN_SESSION_COOKIE, hashPassword, signSessionToken } from '../src/web/sessionAuth.js';

function makeClient(overrides: Partial<AdvisorQueueClient>): AdvisorQueueClient {
  const now = new Date().toISOString();
  return {
    userId: randomUUID(),
    fullName: 'María López',
    phoneNumber: '51988777666',
    email: 'maria@example.com',
    status: 'LEAD',
    trafficLight: 'VERDE',
    planType: 'LEAD_FREE',
    subscriptionStatus: 'NONE',
    createdAt: now,
    lastUserMessageAt: null,
    neverChatted: true,
    inactiveDays: 0,
    age: 34,
    sex: 'F',
    country: 'Perú',
    regionPeru: 'Costa',
    weightKg: 82,
    heightCm: 162,
    bmi: 31.2,
    currentGoals: 'Bajar de peso y reducir barriga',
    workRoutine: 'OFICINA',
    cookingMode: 'MENU_CALLE',
    availableCookingTime: 'MENOS_15_MIN',
    breakfastHabit: 'EN_CASA',
    dailyWaterIntake: 'POCO',
    mealsPerDay: 3,
    mealSchedule: '8am / 1pm / 8pm',
    priorDietExperience: 'PRIMERA_VEZ',
    preferredCookingFat: 'MANTECA_CERDO',
    baseStaplesStatus: 'LISTO_EN_CASA',
    baselineConditions: ['higado_graso'],
    otherConditionsText: null,
    medications: [],
    aiIntakeSummary: 'IMC 31.2, almuerza menú en calle, lista para Fase 1 Estricta.',
    conversationSummary: null,
    onboardingCallStatus: 'PENDIENTE',
    onboardingCallNotes: null,
    onboardingCallAdvisorName: null,
    onboardingCallAt: null,
    onboardingSpeechCache: null,
    onboardingSpeechUpdatedAt: null,
    ...overrides,
  };
}

function createInMemoryAdvisorStore(clients: AdvisorQueueClient[]): AdvisorStore {
  const advisors: AdvisorRecord[] = [];
  const clientMap = new Map(clients.map((c) => [c.userId, c]));

  return {
    async listAdvisors() {
      return advisors.map(toPublicAdvisor);
    },
    async getAdvisorById(id) {
      return advisors.find((a) => a.id === id) ?? null;
    },
    async getAdvisorByEmail(email) {
      const clean = email.trim().toLowerCase();
      return advisors.find((a) => a.email === clean) ?? null;
    },
    async createAdvisor(input) {
      const cleanEmail = input.email.trim().toLowerCase();
      if (advisors.some((a) => a.email === cleanEmail)) {
        throw new Error('Ya existe una asesora registrada con ese correo electrónico.');
      }
      const now = new Date().toISOString();
      const rec: AdvisorRecord = {
        id: randomUUID(),
        full_name: input.fullName.trim(),
        email: cleanEmail,
        password_hash: input.passwordHash,
        whatsapp_number: input.whatsappNumber ?? null,
        active: true,
        last_login_at: null,
        created_at: now,
        updated_at: now,
      };
      advisors.push(rec);
      return toPublicAdvisor(rec);
    },
    async updateAdvisor(id, patch) {
      const rec = advisors.find((a) => a.id === id);
      if (!rec) throw new Error('Asesora no encontrada');
      if (patch.active !== undefined) rec.active = patch.active;
      if (patch.fullName !== undefined) rec.full_name = patch.fullName;
      if (patch.whatsappNumber !== undefined) rec.whatsapp_number = patch.whatsappNumber;
      if (patch.passwordHash !== undefined) rec.password_hash = patch.passwordHash;
      rec.updated_at = new Date().toISOString();
      return toPublicAdvisor(rec);
    },
    async touchAdvisorLogin(id) {
      const rec = advisors.find((a) => a.id === id);
      if (rec) rec.last_login_at = new Date().toISOString();
    },
    async listOnboardingCallQueue() {
      return Array.from(clientMap.values());
    },
    async getClientForAdvisor(userId) {
      return clientMap.get(userId) ?? null;
    },
    async saveOnboardingSpeech(userId, speechText) {
      const c = clientMap.get(userId);
      if (c) {
        c.onboardingSpeechCache = speechText;
        c.onboardingSpeechUpdatedAt = new Date().toISOString();
      }
    },
    async updateOnboardingCallOutcome(userId, input) {
      const c = clientMap.get(userId);
      if (c) {
        c.onboardingCallStatus = input.status;
        c.onboardingCallNotes = input.notes;
        c.onboardingCallAdvisorName = input.advisorName;
        c.onboardingCallAt = new Date().toISOString();
      }
    },
  };
}

describe('Rol Asesoras (/asesor): cuentas individuales, Speech IA, Copiloto, Soporte y aislamiento de permisos', () => {
  it('gestiona cuentas de asesoras, bloquea rutas destructivas de admin, genera speech/copiloto, responde soporte y revoca al desactivar', async () => {
    const app = Fastify();
    const sessionSecret = 'test-advisor-portal-secret-at-least-32-chars!!';

    const leadClient = makeClient({
      userId: 'u-lead-1',
      fullName: 'María Lead',
      status: 'LEAD',
      subscriptionStatus: 'NONE',
    });
    const paidClient = makeClient({
      userId: 'u-vip-1',
      fullName: 'Carlos Pagado',
      status: 'ACTIVO_FASE_1',
      planType: 'PLAN_BASICO',
      subscriptionStatus: 'ACTIVE',
    });
    const redClient = makeClient({
      userId: 'u-red-1',
      fullName: 'Lucía Rojo',
      status: 'BLOQUEADO_ROJO',
      trafficLight: 'ROJO',
      baselineConditions: ['insuficiencia_renal'],
    });

    const advisorStore = createInMemoryAdvisorStore([leadClient, paidClient, redClient]);

    const supportRows: SupportMessageRecord[] = [
      {
        id: 'sm-1',
        user_id: paidClient.userId,
        sender_role: 'USER',
        message: 'Hola, ¿cómo veo mis recetas de desayuno?',
        read_by_admin: false,
        read_by_user: true,
        created_at: new Date().toISOString(),
      },
    ];

    const supportChatStore: SupportChatStore = {
      async listMessagesForUser(uid) {
        return supportRows.filter((r) => r.user_id === uid);
      },
      async markAdminMessagesReadByUser() {},
      async sendUserMessage() {
        throw new Error('not used');
      },
      async countUnreadForUser() {
        return 0;
      },
      async countTotalUnreadForAdmin() {
        return supportRows.filter((r) => r.sender_role === 'USER' && !r.read_by_admin).length;
      },
      async listThreadsForAdmin() {
        return [
          {
            userId: paidClient.userId,
            fullName: paidClient.fullName,
            phoneNumber: paidClient.phoneNumber,
            email: paidClient.email,
            userStatus: paidClient.status,
            lastMessage: supportRows[supportRows.length - 1]!.message,
            lastSenderRole: supportRows[supportRows.length - 1]!.sender_role,
            lastMessageAt: supportRows[supportRows.length - 1]!.created_at,
            unreadCount: supportRows.filter((r) => r.sender_role === 'USER' && !r.read_by_admin)
              .length,
            totalMessages: supportRows.length,
          },
        ];
      },
      async getThreadMessagesForAdmin(uid) {
        return supportRows.filter((r) => r.user_id === uid);
      },
      async markUserMessagesReadByAdmin(uid) {
        for (const r of supportRows) {
          if (r.user_id === uid && r.sender_role === 'USER') r.read_by_admin = true;
        }
      },
      async sendAdminReply(uid, message) {
        const rec: SupportMessageRecord = {
          id: randomUUID(),
          user_id: uid,
          sender_role: 'ADMIN',
          message,
          read_by_admin: true,
          read_by_user: false,
          created_at: new Date().toISOString(),
        };
        supportRows.push(rec);
        return rec;
      },
    };

    const adminStore: AdminStore = {
      async listUsersWithProfiles() {
        return [];
      },
      async getUserById() {
        return null;
      },
      async updateUserFields() {
        throw new Error('not used');
      },
      async deleteUserById() {},
      async getOverviewMetrics() {
        return {
          deepseek: {
            totalTurnsRecent: 0,
            promptTokens: 0,
            cachedPromptTokens: 0,
            cacheHitRatePct: 0,
            avgLatencyMs: 0,
            redFlagEvents: 0,
          },
          openEscalations: [],
          suggestedLabCategories: [],
        };
      },
      async logAdminAction() {},
    };

    const generateReply = vi.fn(async (messages: Array<{ role: string; content: string }>) => {
      const sys = messages[0]?.content ?? '';
      if (sys.includes('GENERADOR DE SPEECH TELEFÓNICO')) {
        return {
          content:
            '1. APERTURA (30 s): "Hola María, revisamos tu ficha (1.62 m, 82 kg) y tu meta de bajar barriga..."\n2. REGLAS: Manteca de cerdo, sal rosada, limón y palta.\n3. DÍA 1: Huevos con palta y estrategia de menú en calle.\n4. CIERRE: Te envío el enlace directo de pago por WhatsApp.',
          usage: { promptTokens: 200, cachedPromptTokens: 150, completionTokens: 60, latencyMs: 140 },
        };
      }
      return {
        content:
          'Dile: "En Fase 1 pausamos las frutas porque su fructosa frena la desinflamación y el hígado graso."\n👉 Si insiste: recuérdale que es temporal mientras bajamos los primeros kilos.',
        usage: { promptTokens: 200, cachedPromptTokens: 150, completionTokens: 40, latencyMs: 110 },
      };
    });

    const skillLoader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    await skillLoader.loadAll();

    registerAdminRoutes(app, {
      webDir: path.resolve(process.cwd(), 'web'),
      store: adminStore,
      whatsappProvider: {
        async sendTextMessage() {
          return { providerMessageId: 'wa-1' };
        },
      },
      supportChatStore,
      advisorStore,
      llmClient: { generateReply },
      adminPassword: 'super-admin-password',
      sessionSecret,
      isProduction: false,
      monthlyQuotaPlanBasico: 300,
      monthlyQuotaPlanFamiliar: 450,
      leadMaxMessages: 5,
    });

    registerAdvisorRoutes(app, {
      webDir: path.resolve(process.cwd(), 'web'),
      advisorStore,
      supportChatStore,
      skillLoader,
      llmClient: { generateReply },
      sessionSecret,
      isProduction: false,
      appPublicUrl: 'https://biovolt.dashbportal.com',
    });

    const adminCookie = `${ADMIN_SESSION_COOKIE}=${signSessionToken(
      { role: 'admin', sub: 'admin', exp: Date.now() + 3600_000 },
      sessionSecret
    )}`;

    // 1. Super Admin crea cuenta individual de asesora
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/admin/advisors',
      headers: { cookie: adminCookie },
      payload: {
        fullName: 'Sofía Ventas',
        email: 'sofia@biovolt.com',
        password: 'ClaveAsesora2026',
        whatsappNumber: '+51999111222',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const createdAdvisor = createRes.json().advisor;
    expect(createdAdvisor.email).toBe('sofia@biovolt.com');
    expect(createdAdvisor.password_hash).toBeUndefined();

    // 2. Asesora inicia sesión en /api/advisor/login
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/advisor/login',
      payload: { email: 'sofia@biovolt.com', password: 'ClaveAsesora2026' },
    });
    expect(loginRes.statusCode).toBe(200);
    const setCookie = loginRes.headers['set-cookie'];
    const advisorCookie = (Array.isArray(setCookie) ? setCookie[0] : String(setCookie)).split(
      ';'
    )[0]!;

    // 3. Aislamiento estricto: la asesora NO puede llamar endpoints destructivos de /api/admin/*
    const forbiddenDelete = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${leadClient.userId}`,
      headers: { cookie: advisorCookie },
    });
    expect(forbiddenDelete.statusCode).toBe(401);

    const forbiddenAdminUsers = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { cookie: advisorCookie },
    });
    expect(forbiddenAdminUsers.statusCode).toBe(401);

    // 4. Asesora consulta la cola de llamadas: Lead recibe link directo de pago; VIP y ROJO no
    const queueRes = await app.inject({
      method: 'GET',
      url: '/api/advisor/queue',
      headers: { cookie: advisorCookie },
    });
    expect(queueRes.statusCode).toBe(200);
    const queueBody = queueRes.json();
    const qLead = queueBody.clients.find((c: { userId: string }) => c.userId === leadClient.userId);
    const qVip = queueBody.clients.find((c: { userId: string }) => c.userId === paidClient.userId);
    const qRed = queueBody.clients.find((c: { userId: string }) => c.userId === redClient.userId);
    expect(qLead.callMode).toBe('CIERRE_VENTA');
    expect(qLead.directPaymentUrl).toContain('https://biovolt.dashbportal.com/pagar?t=');
    expect(qVip.callMode).toBe('BIENVENIDA_VIP');
    expect(qVip.directPaymentUrl).toBeNull();
    expect(qRed.callMode).toBe('RED_ALERT');
    expect(qRed.directPaymentUrl).toBeNull();

    // 5. Speech personalizado (generado + caché en 2da llamada) y candado ROJO
    const speech1 = await app.inject({
      method: 'POST',
      url: `/api/advisor/clients/${leadClient.userId}/speech`,
      headers: { cookie: advisorCookie },
      payload: {},
    });
    expect(speech1.statusCode).toBe(200);
    expect(speech1.json().source).toBe('AI');
    expect(speech1.json().speech).toContain('Manteca de cerdo');

    const speech2 = await app.inject({
      method: 'POST',
      url: `/api/advisor/clients/${leadClient.userId}/speech`,
      headers: { cookie: advisorCookie },
      payload: {},
    });
    expect(speech2.statusCode).toBe(200);
    expect(speech2.json().source).toBe('CACHE');

    const redSpeech = await app.inject({
      method: 'POST',
      url: `/api/advisor/clients/${redClient.userId}/speech`,
      headers: { cookie: advisorCookie },
      payload: {},
    });
    expect(redSpeech.statusCode).toBe(200);
    expect(redSpeech.json().callMode).toBe('RED_ALERT');
    expect(redSpeech.json().speech).toContain('NO VENDER');

    // 6. Copiloto en vivo
    const copilotRes = await app.inject({
      method: 'POST',
      url: `/api/advisor/clients/${leadClient.userId}/copilot`,
      headers: { cookie: advisorCookie },
      payload: { question: '¿Por qué no puedo comer frutas en Fase 1?' },
    });
    expect(copilotRes.statusCode).toBe(200);
    expect(copilotRes.json().answer).toContain('fructosa');

    // 7. Guardar resultado y nota de llamada (y verificar que se inyecta al contexto del bot WhatsApp)
    const outcomeRes = await app.inject({
      method: 'PATCH',
      url: `/api/advisor/clients/${leadClient.userId}/call-status`,
      headers: { cookie: advisorCookie },
      payload: {
        status: 'COMPLETADA',
        notes: 'Empezará mañana con huevos en manteca de cerdo y caldo antes de las 7 pm.',
      },
    });
    expect(outcomeRes.statusCode).toBe(200);
    expect(outcomeRes.json().advisorName).toBe('Sofía Ventas');

    const now = new Date().toISOString();
    const mockUser: UserRecord = {
      id: leadClient.userId,
      phone_number: leadClient.phoneNumber,
      full_name: leadClient.fullName,
      email: leadClient.email,
      password_hash: hashPassword('Test123'),
      status: 'ACTIVO_FASE_1',
      traffic_light: 'VERDE',
      phase_started_at: now,
      next_evaluation_at: null,
      baseline_locked: true,
      lead_message_count: 0,
      plan_type: 'PLAN_BASICO',
      subscription_status: 'ACTIVE',
      subscription_expires_at: null,
      monthly_message_count: 0,
      quota_reset_at: now,
      created_at: now,
      updated_at: now,
    };
    const mockProfile: BiologicalProfileRecord = {
      id: 'p-1',
      user_id: leadClient.userId,
      age: 34,
      sex: 'F',
      country: 'Perú',
      region_peru: 'Costa',
      baseline_conditions: [],
      medications: [],
      dietary_preferences: {},
      current_goals: 'Bajar de peso',
      pending_profile_confirmations: [],
      onboarding_call_notes: leadClient.onboardingCallNotes,
      created_at: now,
      updated_at: now,
    };
    const built = buildContextCachedMessages({
      skillLoader,
      primarySkills: ['03-alimentacion-alta-densidad'],
      secondarySkills: [],
      user: mockUser,
      profile: mockProfile,
      labFlags: [],
      guardrails: evaluateClinicalGuardrails(mockUser, mockProfile, []),
      recentMessages: [],
      currentUserMessage: 'Hola, ya compré todo',
    });
    expect(built.messages[1]?.content).toContain('ACUERDOS DE LA LLAMADA DE BIENVENIDA');
    expect(built.messages[1]?.content).toContain('caldo antes de las 7 pm');

    // 8. Asesora responde en el Chat de Soporte
    const supReply = await app.inject({
      method: 'POST',
      url: `/api/advisor/support/threads/${paidClient.userId}/reply`,
      headers: { cookie: advisorCookie },
      payload: { message: 'Hola Carlos, tus desayunos te llegan directo en el chat oficial de WhatsApp.' },
    });
    expect(supReply.statusCode).toBe(201);

    // 9. Super Admin desactiva a la asesora -> revocación inmediata de su sesión
    const deactRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/advisors/${createdAdvisor.id}`,
      headers: { cookie: adminCookie },
      payload: { active: false },
    });
    expect(deactRes.statusCode).toBe(200);

    const revokedQueue = await app.inject({
      method: 'GET',
      url: '/api/advisor/queue',
      headers: { cookie: advisorCookie },
    });
    expect(revokedQueue.statusCode).toBe(401);

    await app.close();
  });
});
