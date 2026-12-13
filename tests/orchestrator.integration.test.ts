import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ConversationalLlmClient } from '../src/agent/deepseekClient.js';
import {
  EphemeralLabProcessor,
  type DocumentTextExtractor,
} from '../src/agent/ephemeralLabProcessor/ephemeralLabProcessor.js';
import { SkillLoader } from '../src/agent/loader/skillLoader.js';
import { AgentOrchestrator } from '../src/agent/orchestrator.js';
import type { LabFlagCode } from '../src/config/constants.js';
import type { ConversationRepository } from '../src/db/repositories/conversationRepository.js';
import type { LabFlagRepository } from '../src/db/repositories/labFlagRepository.js';
import type { ProfileRepository } from '../src/db/repositories/profileRepository.js';
import type { UserRepository } from '../src/db/repositories/userRepository.js';
import type {
  AgentAuditLogInput,
  BiologicalProfileRecord,
  ConversationMessageRecord,
  PendingProfileConfirmation,
  UserRecord,
} from '../src/db/types.js';

function createMockStack(initialUser: Partial<UserRecord> = {}) {
  const now = new Date().toISOString();
  let user: UserRecord = {
    id: 'u-int-1',
    phone_number: '51900000001',
    full_name: 'Luis',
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
    ...initialUser,
  };

  let profile: BiologicalProfileRecord = {
    id: 'p-int-1',
    user_id: user.id,
    age: 45,
    sex: 'M',
    region_peru: 'Costa',
    baseline_conditions: [],
    medications: [],
    dietary_preferences: {},
    current_goals: 'Bajar grasa abdominal',
    pending_profile_confirmations: [],
    created_at: now,
    updated_at: now,
  };

  const confirmedFlags: LabFlagCode[] = [];
  const messages: ConversationMessageRecord[] = [];
  const audits: AgentAuditLogInput[] = [];

  const userRepo: UserRepository = {
    async findByPhone() {
      return user;
    },
    async findOrCreateByPhone() {
      return user;
    },
    async updateTrafficLightAndStatus(_id, updates) {
      user = { ...user, ...updates };
      return user;
    },
    async completeOnboarding() {
      user = { ...user, status: 'ACTIVO_FASE_1', baseline_locked: true };
      return user;
    },
    async incrementLeadMessageCount() {
      user = { ...user, lead_message_count: user.lead_message_count + 1 };
      return user.lead_message_count;
    },
    async consumeMonthlyQuota(_id, limit) {
      if (user.monthly_message_count >= limit) {
        return { allowed: false, currentCount: user.monthly_message_count, quotaResetAt: user.quota_reset_at };
      }
      user = { ...user, monthly_message_count: user.monthly_message_count + 1 };
      return { allowed: true, currentCount: user.monthly_message_count, quotaResetAt: user.quota_reset_at };
    },
  };

  const profileRepo: ProfileRepository = {
    async getOrCreateByUserId() {
      return { ...profile };
    },
    async setPendingConfirmations(_id, confirmations: PendingProfileConfirmation[]) {
      profile = { ...profile, pending_profile_confirmations: confirmations };
      return { ...profile };
    },
    async appendConfirmedBaselineConditions(_id, newConditions: string[]) {
      profile = {
        ...profile,
        baseline_conditions: Array.from(new Set([...profile.baseline_conditions, ...newConditions])),
      };
      return { ...profile };
    },
    async updateMetricsAndMemory(_id, patch) {
      profile = { ...profile, ...patch };
      return { ...profile };
    },
  };

  const labFlagRepo: LabFlagRepository = {
    async getConfirmedFlagsByUserId() {
      return [...confirmedFlags];
    },
    async saveConfirmedLabFlags(_id, flags) {
      for (const f of flags) {
        if (!confirmedFlags.includes(f)) confirmedFlags.push(f);
      }
      return flags;
    },
    async recordSuggestedLabCategory() {
      // noop
    },
  };

  const conversationRepo: ConversationRepository = {
    async getRecentMessages(_id, limit) {
      return messages.slice(-limit);
    },
    async saveMessage(input) {
      const rec: ConversationMessageRecord = {
        id: `m-${messages.length + 1}`,
        user_id: input.userId,
        role: input.role,
        content: input.content,
        media_type: input.mediaType ?? 'text',
        wa_message_id: input.waMessageId ?? null,
        created_at: new Date().toISOString(),
      };
      messages.push(rec);
      return rec;
    },
    async hasProcessedWaMessageId(waId) {
      return messages.some((m) => m.wa_message_id === waId);
    },
    async logAgentAudit(audit) {
      audits.push(audit);
    },
  };

  return {
    userRepo,
    profileRepo,
    labFlagRepo,
    conversationRepo,
    getUser: () => user,
    getProfile: () => profile,
    getConfirmedFlags: () => confirmedFlags,
    getAudits: () => audits,
  };
}

describe('Integración End-to-End del AgentOrchestrator', () => {
  it('flujo completo: examen renal en RAM → purga buffer → RF-05 pendiente → confirmación expresa → bloqueo de sal', async () => {
    const loader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    await loader.loadAll();

    const stack = createMockStack();

    const mockLlm: ConversationalLlmClient = {
      async classifyJson(sysPrompt) {
        if (sysPrompt.includes('analizador educativo efímero')) {
          return JSON.stringify({
            educational_summary: 'Creatinina ligeramente elevada; consultar con nefrólogo.',
            proposed_lab_flags: ['FLAG_RENAL_ALERT'],
            unknown_biomarkers: [],
          });
        }
        return JSON.stringify({
          primary_skills: ['02-equilibrio-hidroelectrolitico'],
          secondary_skills: [],
          needs_profile_update: false,
          urgency: 'LOW',
          detected_new_conditions: [],
        });
      },
      async generateReply(_messages) {
        // En el segundo turno simulamos un LLM travieso intentando recomendar suero con sal
        if (stack.getConfirmedFlags().includes('FLAG_RENAL_ALERT')) {
          return {
            content: 'Prepara tu suero con sal de 6 gramos de sal por litro hoy.',
            usage: { promptTokens: 2000, cachedPromptTokens: 1600, completionTokens: 40, latencyMs: 120 },
          };
        }
        return {
          content:
            'Ya eliminé tu examen de mi memoria. ¿Confirmas que es tuyo y deseas guardar la alerta renal en tu ficha?',
          usage: { promptTokens: 1800, cachedPromptTokens: 1200, completionTokens: 50, latencyMs: 110 },
        };
      },
    };

    const extractor: DocumentTextExtractor = {
      async extractTextFromBuffer(buf) {
        return buf.toString('utf-8');
      },
    };

    const orchestrator = new AgentOrchestrator({
      skillLoader: loader,
      llmClient: mockLlm,
      userRepo: stack.userRepo,
      profileRepo: stack.profileRepo,
      labFlagRepo: stack.labFlagRepo,
      conversationRepo: stack.conversationRepo,
      ephemeralLabProcessor: new EphemeralLabProcessor(extractor, mockLlm),
      config: {
        monthlyQuotaPlanBasico: 300,
        monthlyQuotaPlanFamiliar: 300,
        leadMaxMessages: 5,
        conversationHistoryLimit: 12,
      },
    });

    // Turno 1: usuario envía examen en RAM
    const labBuffer = Buffer.from('Creatinina: 1.9 mg/dL', 'utf-8');
    const turn1 = await orchestrator.handleTurn({
      phoneNumber: '51900000001',
      messageText: 'Te envío mi análisis de sangre',
      mediaType: 'pdf_lab_ephemeral',
      waMessageId: 'wa-lab-1',
      clinicalMediaBuffer: { buffer: labBuffer, mimeType: 'text/plain' },
    });

    // Buffer purgado en RAM
    expect(labBuffer.every((b) => b === 0)).toBe(true);
    // Skill 08 cargado
    expect(turn1.loadedPrimarySkills).toContain('08-escalamiento-y-examenes');
    // Aún NO está guardado en user_lab_flags (espera confirmación RF-05)
    expect(stack.getConfirmedFlags()).toEqual([]);
    expect(stack.getProfile().pending_profile_confirmations).toHaveLength(1);

    // Turno 2: usuario confirma expresamente y pregunta por suero
    const turn2 = await orchestrator.handleTurn({
      phoneNumber: '51900000001',
      messageText: 'Sí, confirmo que es mío, guárdalo. ¿Cómo preparo mi suero?',
      waMessageId: 'wa-lab-2',
    });

    // Ahora SÍ está persistido el flag y el semáforo pasó a ROJO
    expect(stack.getConfirmedFlags()).toEqual(['FLAG_RENAL_ALERT']);
    expect(stack.getUser().traffic_light).toBe('ROJO');
    expect(turn2.guardrailsTriggered).toContain('BLOCK_HIGH_SODIUM');
    // El post-validador bloqueó la respuesta insegura del LLM
    expect(turn2.replyText).toContain('bloqueado el suero con carga alta de sal');
  });

  it('usuario que reporta trasplante fuerza BLOQUEADO_ROJO inmediato en BD', async () => {
    const loader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    await loader.loadAll();

    const stack = createMockStack();

    const mockLlm: ConversationalLlmClient = {
      async classifyJson() {
        return '{}';
      },
      async generateReply() {
        return {
          content:
            'Por tu seguridad al tener un trasplante con inmunosupresores, pausamos cualquier protocolo intensivo y derivamos a tu médico trasplantólogo.',
          usage: { promptTokens: 2100, cachedPromptTokens: 1700, completionTokens: 60, latencyMs: 95 },
        };
      },
    };

    const orchestrator = new AgentOrchestrator({
      skillLoader: loader,
      llmClient: mockLlm,
      userRepo: stack.userRepo,
      profileRepo: stack.profileRepo,
      labFlagRepo: stack.labFlagRepo,
      conversationRepo: stack.conversationRepo,
      ephemeralLabProcessor: new EphemeralLabProcessor(
        { async extractTextFromBuffer() { return ''; } },
        mockLlm
      ),
      config: {
        monthlyQuotaPlanBasico: 300,
        monthlyQuotaPlanFamiliar: 300,
        leadMaxMessages: 5,
        conversationHistoryLimit: 12,
      },
    });

    const result = await orchestrator.handleTurn({
      phoneNumber: '51900000001',
      messageText: 'Tengo un trasplante renal y tomo tacrolimus como inmunosupresor',
      waMessageId: 'wa-tx-1',
    });

    expect(result.urgency).toBe('RED_FLAG');
    expect(result.guardrailsTriggered).toContain('TRANSPLANT_AUTO_RED');
    expect(stack.getUser().traffic_light).toBe('ROJO');
    expect(stack.getUser().status).toBe('BLOQUEADO_ROJO');
  });

  it('filtro Web primero: bloquea no registrados con pasos y precios (0 tokens DeepSeek) y sin crear fila en BD', async () => {
    const loader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    await loader.loadAll();

    const stack = createMockStack();
    let llmCalled = false;
    let createCalled = false;

    const unregisteredUserRepo: UserRepository = {
      ...stack.userRepo,
      async findByPhone() {
        return null;
      },
      async findOrCreateByPhone(phone, name) {
        createCalled = true;
        return stack.userRepo.findOrCreateByPhone(phone, name);
      },
    };

    const mockLlm: ConversationalLlmClient = {
      async classifyJson() {
        llmCalled = true;
        return '{}';
      },
      async generateReply() {
        llmCalled = true;
        return {
          content: 'no debería ejecutarse',
          usage: { promptTokens: 100, cachedPromptTokens: 0, completionTokens: 10, latencyMs: 10 },
        };
      },
    };

    const orchestrator = new AgentOrchestrator({
      skillLoader: loader,
      llmClient: mockLlm,
      userRepo: unregisteredUserRepo,
      profileRepo: stack.profileRepo,
      labFlagRepo: stack.labFlagRepo,
      conversationRepo: stack.conversationRepo,
      ephemeralLabProcessor: new EphemeralLabProcessor(
        { async extractTextFromBuffer() { return ''; } },
        mockLlm
      ),
      config: {
        monthlyQuotaPlanBasico: 300,
        monthlyQuotaPlanFamiliar: 300,
        leadMaxMessages: 5,
        conversationHistoryLimit: 12,
        requireWebRegistration: true,
        webRegistrationUrl: 'https://biovolt.dashbportal.com/registro',
        planBasicoPriceLabel: 'S/ 30 al mes (~$9 USD)',
        planFamiliarPriceLabel: 'Plan Familiar (hasta 3 números independientes)',
      },
    });

    // 1. Saludo normal de no registrado → pasos + precios + link, 0 tokens
    const res = await orchestrator.handleTurn({
      phoneNumber: '51941523331',
      fullName: 'Maycol',
      messageText: 'Hola, quiero información',
      waMessageId: 'wa-unreg-1',
    });

    expect(llmCalled).toBe(false);
    expect(createCalled).toBe(false);
    expect(res.unregisteredBlocked).toBe(true);
    expect(res.promptTokens).toBe(0);
    expect(res.replyText).toContain('Maycol');
    expect(res.replyText).toContain('https://biovolt.dashbportal.com/registro');
    expect(res.replyText).toContain('S/ 30 al mes');
    expect(res.replyText).toContain('Plan Familiar');

    // 2. Emergencia médica de no registrado → deriva a urgencias SIN mostrar precios
    const emergency = await orchestrator.handleTurn({
      phoneNumber: '51941523331',
      fullName: 'Maycol',
      messageText: 'Tengo dolor de pecho fuerte y no puedo respirar',
      waMessageId: 'wa-unreg-emerg-1',
    });

    expect(llmCalled).toBe(false);
    expect(emergency.urgency).toBe('RED_FLAG');
    expect(emergency.replyText).toContain('SAMU 106');
    expect(emergency.replyText).not.toContain('S/ 30');
  });

  it('usuario en estado PAUSADO recibe mensaje automático de reactivación con 0 tokens', async () => {
    const loader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    await loader.loadAll();

    const stack = createMockStack({ status: 'PAUSADO' });
    let llmCalled = false;

    const mockLlm: ConversationalLlmClient = {
      async classifyJson() {
        llmCalled = true;
        return '{}';
      },
      async generateReply() {
        llmCalled = true;
        return {
          content: '',
          usage: { promptTokens: 100, cachedPromptTokens: 0, completionTokens: 10, latencyMs: 10 },
        };
      },
    };

    const orchestrator = new AgentOrchestrator({
      skillLoader: loader,
      llmClient: mockLlm,
      userRepo: stack.userRepo,
      profileRepo: stack.profileRepo,
      labFlagRepo: stack.labFlagRepo,
      conversationRepo: stack.conversationRepo,
      ephemeralLabProcessor: new EphemeralLabProcessor(
        { async extractTextFromBuffer() { return ''; } },
        mockLlm
      ),
      config: {
        monthlyQuotaPlanBasico: 300,
        monthlyQuotaPlanFamiliar: 300,
        leadMaxMessages: 5,
        conversationHistoryLimit: 12,
        requireWebRegistration: true,
        webRegistrationUrl: 'https://biovolt.dashbportal.com/registro',
      },
    });

    const res = await orchestrator.handleTurn({
      phoneNumber: '51900000001',
      messageText: 'Hola, qué puedo cenar hoy?',
      waMessageId: 'wa-paused-1',
    });

    expect(llmCalled).toBe(false);
    expect(res.quotaExceeded).toBe(true);
    expect(res.replyText).toContain('pausado');
    expect(res.replyText).toContain('https://biovolt.dashbportal.com/registro');
  });

  it('cierre automático de ONBOARDING → ACTIVO_FASE_1 al detectar [[ONBOARDING_COMPLETE]] sin mostrar el marcador', async () => {
    const loader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    await loader.loadAll();

    const stack = createMockStack({ status: 'ONBOARDING', baseline_locked: false });

    const mockLlm: ConversationalLlmClient = {
      async classifyJson() {
        return '{}';
      },
      async generateReply() {
        return {
          content:
            'Tu Ficha Biológica ya quedó lista ✅ ¿Quieres que armemos tus comidas para los próximos 2 días, empezando por el desayuno? [[ONBOARDING_COMPLETE]]',
          usage: { promptTokens: 1500, cachedPromptTokens: 1200, completionTokens: 45, latencyMs: 90 },
        };
      },
    };

    const orchestrator = new AgentOrchestrator({
      skillLoader: loader,
      llmClient: mockLlm,
      userRepo: stack.userRepo,
      profileRepo: stack.profileRepo,
      labFlagRepo: stack.labFlagRepo,
      conversationRepo: stack.conversationRepo,
      ephemeralLabProcessor: new EphemeralLabProcessor(
        { async extractTextFromBuffer() { return ''; } },
        mockLlm
      ),
      config: {
        monthlyQuotaPlanBasico: 300,
        monthlyQuotaPlanFamiliar: 300,
        leadMaxMessages: 5,
        conversationHistoryLimit: 12,
      },
    });

    const res = await orchestrator.handleTurn({
      phoneNumber: '51900000001',
      messageText: 'Duermo 4 de 5 y no tengo cómo medirme la cintura ahora',
      waMessageId: 'wa-onb-done-1',
    });

    expect(stack.getUser().status).toBe('ACTIVO_FASE_1');
    expect(stack.getUser().baseline_locked).toBe(true);
    expect(res.replyText).not.toContain('[[ONBOARDING_COMPLETE]]');
    expect(res.replyText).toContain('desayuno');
  });
});
