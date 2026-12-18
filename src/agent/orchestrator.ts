import type { PrimarySkillId, SecondarySkillId } from '../config/constants.js';
import type { ConversationRepository } from '../db/repositories/conversationRepository.js';
import type { LabFlagRepository } from '../db/repositories/labFlagRepository.js';
import type { ProfileRepository } from '../db/repositories/profileRepository.js';
import type { UserRepository } from '../db/repositories/userRepository.js';
import type { MediaType, RouterUrgency } from '../db/types.js';
import { isTier1PhoneNumber, resolvePricingTier } from '../payments/pricingTier.js';
import type { ConversationalLlmClient } from './deepseekClient.js';
import type {
  EphemeralLabExtractionResult,
  EphemeralLabProcessor,
  MediaBufferFetcher,
} from './ephemeralLabProcessor/ephemeralLabProcessor.js';
import {
  evaluateClinicalGuardrails,
  validateResponseAgainstGuardrails,
} from './guardrails/clinicalGuardrails.js';
import {
  mentionsThirdParty,
  Rf05Manager,
} from './guardrails/rf05Manager.js';
import { validateAndSanitizeWhiteLabel } from './guardrails/whiteLabelValidator.js';
import type { SkillLoader } from './loader/skillLoader.js';
import { extractTurnMemoryUpdate } from './memory/turnMemoryExtractor.js';
import { buildContextCachedMessages } from './promptBuilder/contextCacheBuilder.js';
import { detectEmergencyRedFlag } from './router/deterministicOverrides.js';
import { SkillRouter } from './router/semanticRouter.js';
import { signSessionToken } from '../web/sessionAuth.js';

export interface TurnInput {
  phoneNumber: string;
  fullName?: string;
  messageText: string;
  mediaType?: MediaType;
  waMessageId?: string | null;
  clinicalMedia?: {
    fetcher: MediaBufferFetcher;
    mediaIdOrUrl: string;
  };
  /** Alternativa directa para pruebas unitarias en memoria */
  clinicalMediaBuffer?: {
    buffer: Buffer;
    mimeType: string;
  };
}

export interface TurnOutput {
  replyText: string;
  loadedPrimarySkills: PrimarySkillId[];
  loadedSecondarySkills: SecondarySkillId[];
  urgency: RouterUrgency;
  guardrailsTriggered: string[];
  whiteLabelSanitized: boolean;
  quotaExceeded: boolean;
  unregisteredBlocked?: boolean;
  cachedPromptTokens: number;
  promptTokens: number;
}

export interface OrchestratorDependencies {
  skillLoader: SkillLoader;
  llmClient: ConversationalLlmClient;
  userRepo: UserRepository;
  profileRepo: ProfileRepository;
  labFlagRepo: LabFlagRepository;
  conversationRepo: ConversationRepository;
  ephemeralLabProcessor: EphemeralLabProcessor;
  config: {
    monthlyQuotaPlanBasico: number;
    monthlyQuotaPlanFamiliar: number;
    leadMaxMessages: number;
    conversationHistoryLimit: number;
    requireWebRegistration?: boolean;
    webRegistrationUrl?: string;
    paymentLinkUrl?: string;
    appPublicUrl?: string;
    sessionSecret?: string;
    planBasicoPriceLabel?: string;
    planFamiliarPriceLabel?: string;
  };
}

function buildUnregisteredWelcomeMessage(options: {
  fullName?: string;
  webRegistrationUrl: string;
  planBasicoPriceLabel: string;
  planFamiliarPriceLabel: string;
  isTier1Usd?: boolean;
}): string {
  const greeting = options.fullName ? `¡Hola, ${options.fullName}!` : '¡Hola!';
  const plansBlock = options.isTier1Usd
    ? [
        '*Planes disponibles (PayPal · Tarjetas internacionales):*',
        '• *Básico Mensual:* $15 USD / mes (1 número · sin compromiso).',
        '• *Básico Trimestral (Recomendado):* $42 USD / 3 meses ($14 USD/mes).',
        '• *Familiar Mensual:* $30 USD / mes (hasta 3 números independientes · $10 USD c/u).',
      ]
    : [
        '*Planes en oferta de temporada (Mercado Pago · Tarjetas · Billeteras):*',
        `• *Básico Mensual:* ${options.planBasicoPriceLabel} (1 número · sin compromiso).`,
        '• *Básico Trimestral (Recomendado):* S/ 90 / 3 meses (antes S/ 120 · S/ 30/mes · ahorra 25 %).',
        `• *Familiar Mensual:* ${options.planFamiliarPriceLabel} (antes S/ 80).`,
      ];

  return [
    `${greeting} Qué gusto saludarte. 👋`,
    'Soy tu acompañante diario de nutrición y hábitos biológicos por WhatsApp. Por seguridad (para conocer tu punto de partida y no cruzar datos), primero necesitamos que completes tu registro inicial en nuestra web.',
    `*¿Cómo empezar en 3 pasos?*`,
    `1️⃣ Ingresa aquí y completa tu filtro inicial (2 min): ${options.webRegistrationUrl}`,
    '2️⃣ Revisa tu resultado del semáforo de seguridad y elige tu plan.',
    '3️⃣ Vuelve a escribirme por este mismo WhatsApp y arrancamos tu acompañamiento.',
    ...plansBlock,
  ].join('\n\n');
}

function buildEmergencyNoSalesMessage(fullName?: string): string {
  const prefix = fullName ? `${fullName}, por` : 'Por';
  return [
    `${prefix} lo que describes, esto requiere atención médica presencial inmediata y no un consejo de alimentación ni hábitos.`,
    'Por favor, acude sin demora a *urgencias* o llama a las líneas de emergencia locales (en Perú: *SAMU 106*, *Bomberos 116*, o en crisis emocional *Línea 113 opción 5 del MINSA*).',
  ].join('\n\n');
}

function buildPausedAccountMessage(options: {
  fullName?: string;
  webRegistrationUrl: string;
  planBasicoPriceLabel: string;
}): string {
  const greeting = options.fullName ? `¡Hola, ${options.fullName}!` : '¡Hola!';
  return [
    `${greeting} Tu acompañamiento se encuentra actualmente *pausado*.`,
    `Para retomar tu ficha biológica y seguimiento diario (*Plan Básico: ${options.planBasicoPriceLabel}*), reactiva tu acceso aquí: ${options.webRegistrationUrl}`,
    'Apenas esté activo, escríbeme por aquí y continuamos exactamente donde lo dejamos.',
  ].join('\n\n');
}

export class AgentOrchestrator {
  private readonly router: SkillRouter;
  private readonly rf05Manager: Rf05Manager;

  constructor(private readonly deps: OrchestratorDependencies) {
    this.router = new SkillRouter(deps.llmClient);
    this.rf05Manager = new Rf05Manager(deps.profileRepo, deps.labFlagRepo);
  }

  private buildDirectPaymentUrl(userId: string): string {
    if (this.deps.config.appPublicUrl && this.deps.config.sessionSecret) {
      const token = signSessionToken(
        {
          role: 'user',
          sub: userId,
          exp: Date.now() + 24 * 60 * 60 * 1000, // Válido 24 horas
        },
        this.deps.config.sessionSecret
      );
      const base = this.deps.config.appPublicUrl.replace(/\/$/, '');
      return `${base}/pagar?t=${encodeURIComponent(token)}`;
    }
    return (
      this.deps.config.paymentLinkUrl ??
      this.deps.config.webRegistrationUrl ??
      'https://biovolt.dashbportal.com/app'
    );
  }

  async handleTurn(input: TurnInput): Promise<TurnOutput> {
    // 0. Idempotencia básica por wa_message_id (evita duplicados por reintentos de Meta)
    if (input.waMessageId) {
      const alreadyProcessed = await this.deps.conversationRepo.hasProcessedWaMessageId(
        input.waMessageId
      );
      if (alreadyProcessed) {
        return {
          replyText: '',
          loadedPrimarySkills: [],
          loadedSecondarySkills: [],
          urgency: 'LOW',
          guardrailsTriggered: [],
          whiteLabelSanitized: false,
          quotaExceeded: false,
          cachedPromptTokens: 0,
          promptTokens: 0,
        };
      }
    }

    // 1. Filtro "Web primero" para números NO registrados (0 tokens DeepSeek)
    const requireWebRegistration = this.deps.config.requireWebRegistration ?? false;
    const webRegistrationUrl =
      this.deps.config.webRegistrationUrl ?? 'https://biovolt.dashbportal.com/registro';
    const isTier1Phone = isTier1PhoneNumber(input.phoneNumber);
    const planBasicoPriceLabel = isTier1Phone
      ? '$15 USD / mes'
      : (this.deps.config.planBasicoPriceLabel ?? 'S/ 35 al mes (antes S/ 40)');
    const planFamiliarPriceLabel = isTier1Phone
      ? '$30 USD / mes (hasta 3 números · $10 USD c/u)'
      : (this.deps.config.planFamiliarPriceLabel ??
        'Plan Familiar (hasta 3 números independientes)');

    let user = await this.deps.userRepo.findByPhone(input.phoneNumber);

    if (!user && requireWebRegistration) {
      // Zero-Retention: si llegó buffer clínico de un no registrado, purgarlo de inmediato
      if (input.clinicalMediaBuffer) {
        input.clinicalMediaBuffer.buffer.fill(0);
      }

      // Excepción ética/clínica: ante urgencia médica o crisis aguda, derivar SIN vender
      if (detectEmergencyRedFlag(input.messageText)) {
        return {
          replyText: buildEmergencyNoSalesMessage(input.fullName),
          loadedPrimarySkills: ['08-escalamiento-y-examenes'],
          loadedSecondarySkills: [],
          urgency: 'RED_FLAG',
          guardrailsTriggered: [],
          whiteLabelSanitized: false,
          quotaExceeded: false,
          unregisteredBlocked: true,
          cachedPromptTokens: 0,
          promptTokens: 0,
        };
      }

      return {
        replyText: buildUnregisteredWelcomeMessage({
          fullName: input.fullName,
          webRegistrationUrl,
          planBasicoPriceLabel,
          planFamiliarPriceLabel,
          isTier1Usd: isTier1Phone,
        }),
        loadedPrimarySkills: [],
        loadedSecondarySkills: [],
        urgency: 'LOW',
        guardrailsTriggered: [],
        whiteLabelSanitized: false,
        quotaExceeded: false,
        unregisteredBlocked: true,
        cachedPromptTokens: 0,
        promptTokens: 0,
      };
    }

    if (!user) {
      user = await this.deps.userRepo.findOrCreateByPhone(input.phoneNumber, input.fullName);
    }

    // 1B. Usuario con cuenta PAUSADA (salvo emergencia médica aguda)
    if (user.status === 'PAUSADO') {
      if (input.clinicalMediaBuffer) {
        input.clinicalMediaBuffer.buffer.fill(0);
      }
      if (detectEmergencyRedFlag(input.messageText)) {
        return {
          replyText: buildEmergencyNoSalesMessage(user.full_name ?? input.fullName),
          loadedPrimarySkills: ['08-escalamiento-y-examenes'],
          loadedSecondarySkills: [],
          urgency: 'RED_FLAG',
          guardrailsTriggered: [],
          whiteLabelSanitized: false,
          quotaExceeded: false,
          cachedPromptTokens: 0,
          promptTokens: 0,
        };
      }
      return {
        replyText: buildPausedAccountMessage({
          fullName: user.full_name ?? input.fullName ?? undefined,
          webRegistrationUrl: this.buildDirectPaymentUrl(user.id),
          planBasicoPriceLabel,
        }),
        loadedPrimarySkills: [],
        loadedSecondarySkills: [],
        urgency: 'LOW',
        guardrailsTriggered: [],
        whiteLabelSanitized: false,
        quotaExceeded: true,
        cachedPromptTokens: 0,
        promptTokens: 0,
      };
    }

    // 1C. Cargar ficha biológica y lab flags confirmados
    let profile = await this.deps.profileRepo.getOrCreateByUserId(user.id);
    let labFlags = await this.deps.labFlagRepo.getConfirmedFlagsByUserId(user.id);

    // 2. Control de cuotas (LEAD vs suscriptores activos)
    if (user.status === 'LEAD') {
      if (user.lead_message_count >= this.deps.config.leadMaxMessages) {
        const paymentLink = this.buildDirectPaymentUrl(user.id);
        const userTier = resolvePricingTier({
          userCountry: profile.country,
          phoneNumber: user.phone_number,
        });
        const greetingName = user.full_name ? `, ${user.full_name}` : '';
        const leadCapMsg =
          userTier === 'TIER1_USD'
            ? [
                `Hola${greetingName} 👋 Completaste tus ${this.deps.config.leadMaxMessages} mensajes de diagnóstico inicial en *BioVolt*.`,
                `Para abrir tu *Ficha Biológica Viva* y continuar con tu acompañamiento 24/7, elige tu plan (*Básico $15 USD/mes*, *Trimestral $42 USD/3 meses* o *Familiar $30 USD/mes* para 3 números) y paga directo con PayPal aquí:\n${paymentLink}`,
                'Apenas se confirme tu pago, activamos tu Día 1 automáticamente.',
              ].join('\n\n')
            : [
                `Hola${greetingName} 👋 Completaste tus ${this.deps.config.leadMaxMessages} mensajes de diagnóstico inicial en *BioVolt*.`,
                `Para abrir tu *Ficha Biológica Viva* y continuar con tu acompañamiento 24/7, elige tu plan (desde *${planBasicoPriceLabel}*, Trimestral *S/ 75* ahorrando 17 %, o Familiar *S/ 69*) y paga directo sin iniciar sesión aquí:\n${paymentLink}`,
                'Apenas se apruebe tu pago con Mercado Pago, activamos tu Día 1 automáticamente.',
              ].join('\n\n');
        return {
          replyText: leadCapMsg,
          loadedPrimarySkills: ['00-embudo-cierre'],
          loadedSecondarySkills: [],
          urgency: 'LOW',
          guardrailsTriggered: [],
          whiteLabelSanitized: false,
          quotaExceeded: true,
          cachedPromptTokens: 0,
          promptTokens: 0,
        };
      }
      await this.deps.userRepo.incrementLeadMessageCount(user.id);
    } else if (user.status !== 'BLOQUEADO_ROJO') {
      const limit =
        user.plan_type === 'PLAN_FAMILIAR'
          ? this.deps.config.monthlyQuotaPlanFamiliar
          : this.deps.config.monthlyQuotaPlanBasico;

      const quota = await this.deps.userRepo.consumeMonthlyQuota(user.id, limit);
      if (!quota.allowed) {
        const quotaMsg =
          'Has alcanzado el límite de mensajes incluidos en tu ciclo mensual actual. Tu cuota se renovará automáticamente en tu próxima fecha de corte; si necesitas soporte o ampliar tu plan, avísanos para derivarte con un asesor.';
        return {
          replyText: quotaMsg,
          loadedPrimarySkills: [],
          loadedSecondarySkills: [],
          urgency: 'LOW',
          guardrailsTriggered: [],
          whiteLabelSanitized: false,
          quotaExceeded: true,
          cachedPromptTokens: 0,
          promptTokens: 0,
        };
      }
    }

    // 3. Procesamiento efímero en RAM si llega examen clínico (PDF/imagen)
    const hasClinicalMedia = Boolean(input.clinicalMedia || input.clinicalMediaBuffer);
    let labResult: EphemeralLabExtractionResult | null = null;

    if (input.clinicalMedia) {
      labResult = await this.deps.ephemeralLabProcessor.downloadAndProcess(
        input.clinicalMedia.fetcher,
        input.clinicalMedia.mediaIdOrUrl
      );
    } else if (input.clinicalMediaBuffer) {
      labResult = await this.deps.ephemeralLabProcessor.processBuffer(
        input.clinicalMediaBuffer.buffer,
        input.clinicalMediaBuffer.mimeType
      );
    }

    // Registrar categorías desconocidas sin PII en suggested_lab_categories
    if (labResult && labResult.suggestedUnknownCategories.length > 0) {
      for (const unknown of labResult.suggestedUnknownCategories) {
        await this.deps.labFlagRepo.recordSuggestedLabCategory(
          unknown.normalizedKey,
          unknown.suggestedName,
          unknown.contextHint
        );
      }
    }

    // 4. Protocolo RF-05: resolver confirmaciones pendientes antes de enrutar
    const isThirdParty = mentionsThirdParty(input.messageText);
    const rf05Resolution = await this.rf05Manager.resolvePendingIfAnswered(
      user.id,
      profile,
      input.messageText
    );
    if (rf05Resolution.action === 'CONFIRMED_AND_PERSISTED') {
      profile = await this.deps.profileRepo.getOrCreateByUserId(user.id);
      labFlags = await this.deps.labFlagRepo.getConfirmedFlagsByUserId(user.id);
    } else if (rf05Resolution.action === 'REJECTED_OR_THIRD_PARTY_CLEARED') {
      profile = await this.deps.profileRepo.getOrCreateByUserId(user.id);
    }

    // 5. Enrutamiento 3 capas (Prioridad 1 Seguridad/Labs → Prioridad 2 Estado → Prioridad 3 DeepSeek JSON)
    const route = await this.router.route({
      user,
      profile,
      messageText: input.messageText,
      hasClinicalMedia,
    });

    // 6. Proponer actualizaciones pendientes RF-05 (sin escribir directo en ficha ni user_lab_flags)
    if (!isThirdParty) {
      const proposedConditions = route.detected_new_conditions;
      const proposedFlags = labResult?.proposedLabFlags ?? [];

      if (proposedConditions.length > 0 || proposedFlags.length > 0) {
        const updatedPending = await this.rf05Manager.stageProposedUpdates(user.id, profile, {
          conditions: proposedConditions,
          labFlags: proposedFlags,
          source: labResult ? 'ephemeral_lab' : 'conversation',
        });
        profile = {
          ...profile,
          pending_profile_confirmations: updatedPending,
        };
      }
    }

    // 7. Evaluar Candados Clínicos Duros (Hardcoded)
    // Si en el turno actual se mencionó trasplante (aunque aún no confirmado), aplicar candado inmediato
    const effectiveConditionsForSafety = route.detected_new_conditions.includes(
      'trasplante_inmunosupresores'
    )
      ? Array.from(new Set([...profile.baseline_conditions, 'trasplante_inmunosupresores']))
      : profile.baseline_conditions;

    const guardrails = evaluateClinicalGuardrails(
      user,
      { ...profile, baseline_conditions: effectiveConditionsForSafety },
      labFlags
    );

    // Forzar semáforo ROJO en BD si los candados lo exigen (ej. trasplante_inmunosupresores)
    if (
      (guardrails.forcedTrafficLight && guardrails.forcedTrafficLight !== user.traffic_light) ||
      (guardrails.forcedStatus && guardrails.forcedStatus !== user.status)
    ) {
      user = await this.deps.userRepo.updateTrafficLightAndStatus(user.id, {
        traffic_light: guardrails.forcedTrafficLight ?? user.traffic_light,
        status: guardrails.forcedStatus ?? user.status,
      });
    }

    // 8. Leer ventana deslizante de historial y construir mensajes con DeepSeek Context Caching
    const recentMessages = await this.deps.conversationRepo.getRecentMessages(
      user.id,
      this.deps.config.conversationHistoryLimit
    );

    const built = buildContextCachedMessages({
      skillLoader: this.deps.skillLoader,
      primarySkills: route.primary_skills,
      secondarySkills: route.secondary_skills,
      user,
      profile,
      labFlags,
      guardrails,
      recentMessages,
      currentUserMessage: input.messageText,
      ephemeralLabSummary: labResult?.educationalSummaryForPrompt ?? null,
      thirdPartyDetected: isThirdParty,
      historyLimit: this.deps.config.conversationHistoryLimit,
    });

    // 9. Invocar DeepSeek API (temperatura 0.5)
    const llmReply = await this.deps.llmClient.generateReply(built.messages, 0.5);

    // 9B. Detectar cierre automático de onboarding ([[ONBOARDING_COMPLETE]]) y limpiar marcador
    const ONBOARDING_COMPLETE_MARKER = /\[\[ONBOARDING_COMPLETE\]\]/g;
    const onboardingCompletedNow = ONBOARDING_COMPLETE_MARKER.test(llmReply.content);
    let finalReply = llmReply.content.replace(ONBOARDING_COMPLETE_MARKER, '').trim();

    if (
      onboardingCompletedNow &&
      (user.status === 'ONBOARDING' || (user.status === 'ACTIVO_FASE_1' && !user.baseline_locked)) &&
      guardrails.forcedStatus !== 'BLOQUEADO_ROJO'
    ) {
      user = await this.deps.userRepo.completeOnboarding(user.id);
      if (profile.prior_diet_experience === 'MAS_DE_1_MES_FASE_2') {
        user = await this.deps.userRepo.updateTrafficLightAndStatus(user.id, {
          traffic_light: user.traffic_light,
          status: 'ACTIVO_FASE_2',
        });
      }
    }

    // 10. Post-validación de candados clínicos + 100 % Marca Blanca
    const postGuardrailCheck = validateResponseAgainstGuardrails(finalReply, guardrails);
    if (!postGuardrailCheck.safe && postGuardrailCheck.safeFallbackResponse) {
      finalReply = postGuardrailCheck.safeFallbackResponse;
    }

    const whiteLabel = validateAndSanitizeWhiteLabel(finalReply);
    finalReply = whiteLabel.sanitizedText;

    // 11. Persistir turno conversacional (sin almacenar archivos ni valores crudos del examen)
    const userMessageContentToStore = hasClinicalMedia
      ? `${input.messageText} [Archivo clínico procesado de forma efímera y eliminado de RAM]`
      : input.messageText;

    await this.deps.conversationRepo.saveMessage({
      userId: user.id,
      role: 'user',
      content: userMessageContentToStore,
      mediaType: input.mediaType ?? 'text',
      waMessageId: input.waMessageId ?? null,
    });

    const savedAssistantMsg = await this.deps.conversationRepo.saveMessage({
      userId: user.id,
      role: 'assistant',
      content: finalReply,
      mediaType: 'text',
    });

    // 12. Auditoría técnica
    await this.deps.conversationRepo.logAgentAudit({
      user_id: user.id,
      conversation_message_id: savedAssistantMsg.id,
      loaded_primary_skills: built.orderedPrimarySkills,
      loaded_secondary_skills: built.orderedSecondarySkills,
      router_urgency: route.urgency,
      guardrails_triggered: guardrails.activeCodes,
      prompt_tokens: llmReply.usage.promptTokens,
      cached_prompt_tokens: llmReply.usage.cachedPromptTokens,
      completion_tokens: llmReply.usage.completionTokens,
      latency_ms: llmReply.usage.latencyMs,
      white_label_sanitized: !whiteLabel.valid,
    });

    // 13. Actualizar métricas de progreso (peso, cintura, nivel) y resumen vivo del hilo (no bloqueante)
    if (!isThirdParty && !hasClinicalMedia && user.status !== 'LEAD') {
      try {
        const memoryPatch = await extractTurnMemoryUpdate(this.deps.llmClient, {
          profile,
          userMessage: input.messageText,
          assistantReply: finalReply,
        });
        const hasAnyUpdate = Object.values(memoryPatch).some(
          (val) => val !== undefined && val !== null && val !== ''
        );
        if (hasAnyUpdate) {
          await this.deps.profileRepo.updateMetricsAndMemory(user.id, memoryPatch);
        }
      } catch {
        // Nunca interrumpir el envío de la respuesta al usuario por un fallo de memoria secundaria
      }
    }

    return {
      replyText: finalReply,
      loadedPrimarySkills: built.orderedPrimarySkills,
      loadedSecondarySkills: built.orderedSecondarySkills,
      urgency: route.urgency,
      guardrailsTriggered: guardrails.activeCodes,
      whiteLabelSanitized: !whiteLabel.valid,
      quotaExceeded: false,
      cachedPromptTokens: llmReply.usage.cachedPromptTokens,
      promptTokens: llmReply.usage.promptTokens,
    };
  }
}
