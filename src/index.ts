import path from 'node:path';
import Fastify from 'fastify';
import { DeepSeekClient } from './agent/deepseekClient.js';
import {
  DefaultMemoryTextExtractor,
  EphemeralLabProcessor,
} from './agent/ephemeralLabProcessor/ephemeralLabProcessor.js';
import { SkillLoader } from './agent/loader/skillLoader.js';
import { AgentOrchestrator } from './agent/orchestrator.js';
import {
  ProactiveFollowupService,
  SupabaseProactiveStore,
} from './agent/proactive/proactiveFollowupService.js';
import { getEnv } from './config/env.js';
import { SupabaseConversationRepository } from './db/repositories/conversationRepository.js';
import { SupabaseLabFlagRepository } from './db/repositories/labFlagRepository.js';
import { SupabaseProfileRepository } from './db/repositories/profileRepository.js';
import { SupabaseUserRepository } from './db/repositories/userRepository.js';
import { getSupabaseClient } from './db/supabaseClient.js';
import { EvolutionWhatsAppProvider } from './whatsapp/providers/evolutionProvider.js';
import { MetaCloudWhatsAppProvider } from './whatsapp/providers/metaCloudProvider.js';
import type { WhatsAppProvider } from './whatsapp/types.js';
import { WhisperMemoryVoiceTranscriber } from './whatsapp/voiceTranscriber.js';
import { registerWhatsAppWebhookRoutes } from './whatsapp/webhookHandler.js';
import { SupabaseAdvisorStore } from './advisors/advisorStore.js';
import { registerAdvisorRoutes } from './web/advisorRoutes.js';
import { registerAdminRoutes, SupabaseAdminStore } from './web/adminRoutes.js';
import { registerPortalRoutes, SupabasePortalStore } from './web/portalRoutes.js';
import {
  registerWebRoutes,
  SupabaseWebRegistrationPersistence,
} from './web/registerRoute.js';
import { HttpMercadoPagoGateway } from './payments/mercadoPago.js';
import { HttpPayPalGateway } from './payments/paypal.js';
import { registerPaymentRoutes, SupabasePaymentStore } from './payments/paymentRoutes.js';
import { FamilyPlanService, SupabaseFamilyPlanStore } from './family/familyPlanService.js';
import { SupabaseSupportChatStore } from './support/supportChatStore.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();

  // 1. Cargar toda la base de conocimiento Markdown en RAM (CERO RAG vectorial)
  const agentDir = path.resolve(process.cwd(), env.AGENT_DIR);
  const skillLoader = new SkillLoader(agentDir);
  await skillLoader.loadAll();

  // 2. Inicializar clientes de infraestructura (Supabase + DeepSeek)
  const supabase = getSupabaseClient();
  const deepseekClient = new DeepSeekClient({
    apiKey: env.DEEPSEEK_API_KEY,
    baseURL: env.DEEPSEEK_BASE_URL,
    model: env.DEEPSEEK_MODEL,
  });

  // 3. Repositorios y procesador efímero RAM-only
  const userRepo = new SupabaseUserRepository(supabase);
  const profileRepo = new SupabaseProfileRepository(supabase);
  const labFlagRepo = new SupabaseLabFlagRepository(supabase);
  const conversationRepo = new SupabaseConversationRepository(supabase);
  const ephemeralLabProcessor = new EphemeralLabProcessor(
    new DefaultMemoryTextExtractor(),
    deepseekClient
  );

  // 4. Orquestador del Agente
  const orchestrator = new AgentOrchestrator({
    skillLoader,
    llmClient: deepseekClient,
    userRepo,
    profileRepo,
    labFlagRepo,
    conversationRepo,
    ephemeralLabProcessor,
    config: {
      monthlyQuotaPlanBasico: env.MONTHLY_QUOTA_PLAN_BASICO,
      monthlyQuotaPlanFamiliar: env.MONTHLY_QUOTA_PLAN_FAMILIAR,
      leadMaxMessages: env.LEAD_MAX_MESSAGES,
      conversationHistoryLimit: env.CONVERSATION_HISTORY_LIMIT,
      requireWebRegistration: env.REQUIRE_WEB_REGISTRATION,
      webRegistrationUrl: env.WEB_REGISTRATION_URL,
      paymentLinkUrl: env.PAYMENT_LINK_URL,
      appPublicUrl: env.APP_PUBLIC_URL,
      sessionSecret: env.SESSION_SECRET,
      planBasicoPriceLabel: env.PLAN_BASICO_PRICE_LABEL,
      planFamiliarPriceLabel: env.PLAN_FAMILIAR_PRICE_LABEL,
    },
  });

  // 5. Proveedor de WhatsApp abstraído
  const provider: WhatsAppProvider =
    env.WHATSAPP_PROVIDER === 'evolution'
      ? new EvolutionWhatsAppProvider({
          apiUrl: env.EVOLUTION_API_URL,
          apiKey: env.EVOLUTION_API_KEY,
          instanceName: env.EVOLUTION_INSTANCE_NAME,
          webhookSecret: env.EVOLUTION_WEBHOOK_SECRET,
        })
      : new MetaCloudWhatsAppProvider({
          appSecret: env.META_WA_APP_SECRET,
          accessToken: env.META_WA_ACCESS_TOKEN,
          phoneNumberId: env.META_WA_PHONE_NUMBER_ID,
          apiVersion: env.META_WA_API_VERSION,
        });

  const voiceTranscriber = new WhisperMemoryVoiceTranscriber({
    apiKey: env.WHISPER_API_KEY,
    baseURL: env.WHISPER_BASE_URL,
    model: env.WHISPER_MODEL,
  });

  // 6. Servidor Fastify
  const app = Fastify({ logger: true });

  app.get('/health', async () => ({
    status: 'ok',
    provider: provider.name,
    knowledgeBaseLoaded: true,
    timestamp: new Date().toISOString(),
  }));

  const { debouncer } = registerWhatsAppWebhookRoutes(app, {
    provider,
    orchestrator,
    voiceTranscriber,
    verifyToken: env.META_WA_VERIFY_TOKEN,
    debounceWindowMs: env.DEBOUNCE_WINDOW_MS,
    logger: app.log,
  });

  // 7. Landing + Registro + Portal de Usuario (/app) + Panel Admin (/admin)
  const webDir = path.resolve(process.cwd(), env.WEB_DIR);
  const familyService = new FamilyPlanService(new SupabaseFamilyPlanStore(supabase));
  const supportChatStore = new SupabaseSupportChatStore(supabase);

  registerWebRoutes(app, {
    webDir,
    persistence: new SupabaseWebRegistrationPersistence(supabase),
    whatsappBotNumber: env.WHATSAPP_BOT_NUMBER,
    planBasicoPriceLabel: env.PLAN_BASICO_PRICE_LABEL,
    planFamiliarPriceLabel: env.PLAN_FAMILIAR_PRICE_LABEL,
    whatsappProvider: provider,
    welcomeTemplateName: env.META_WA_TEMPLATE_WELCOME,
    templateLanguageCode: env.META_WA_TEMPLATE_LANG,
    sessionSecret: env.SESSION_SECRET,
    isProduction: env.NODE_ENV === 'production',
    familyService,
    llmClient: deepseekClient,
  });

  registerPortalRoutes(app, {
    webDir,
    store: new SupabasePortalStore(supabase),
    familyService,
    supportChatStore,
    appPublicUrl: env.APP_PUBLIC_URL,
    sessionSecret: env.SESSION_SECRET,
    isProduction: env.NODE_ENV === 'production',
    whatsappBotNumber: env.WHATSAPP_BOT_NUMBER,
    supportWhatsappNumber: env.SUPPORT_WHATSAPP_NUMBER,
    monthlyQuotaPlanBasico: env.MONTHLY_QUOTA_PLAN_BASICO,
    monthlyQuotaPlanFamiliar: env.MONTHLY_QUOTA_PLAN_FAMILIAR,
    leadMaxMessages: env.LEAD_MAX_MESSAGES,
  });

  const proactiveService = new ProactiveFollowupService(
    new SupabaseProactiveStore(supabase),
    provider,
    {
      enabled: env.PROACTIVE_FOLLOWUP_ENABLED,
      templateName: env.META_WA_TEMPLATE_GENERAL,
      templateLanguageCode: env.META_WA_TEMPLATE_LANG,
      inactiveDays: env.PROACTIVE_INACTIVE_DAYS,
      cooldownDays: env.PROACTIVE_COOLDOWN_DAYS,
      sendHourPeru: env.PROACTIVE_SEND_HOUR_PERU,
      checkIntervalMinutes: env.PROACTIVE_CHECK_INTERVAL_MINUTES,
    },
    app.log
  );

  const adminStore = new SupabaseAdminStore(supabase);
  const advisorStore = new SupabaseAdvisorStore(supabase);

  registerAdminRoutes(app, {
    webDir,
    store: adminStore,
    whatsappProvider: provider,
    proactiveService,
    familyService,
    supportChatStore,
    advisorStore,
    llmClient: deepseekClient,
    adminPassword: env.ADMIN_PASSWORD,
    sessionSecret: env.SESSION_SECRET,
    isProduction: env.NODE_ENV === 'production',
    monthlyQuotaPlanBasico: env.MONTHLY_QUOTA_PLAN_BASICO,
    monthlyQuotaPlanFamiliar: env.MONTHLY_QUOTA_PLAN_FAMILIAR,
    leadMaxMessages: env.LEAD_MAX_MESSAGES,
  });

  registerAdvisorRoutes(app, {
    webDir,
    advisorStore,
    supportChatStore,
    skillLoader,
    llmClient: deepseekClient,
    sessionSecret: env.SESSION_SECRET,
    isProduction: env.NODE_ENV === 'production',
    appPublicUrl: env.APP_PUBLIC_URL,
    onAdvisorAudit: (targetUserId, action, details) =>
      adminStore.logAdminAction(targetUserId, action, details),
  });

  // 8. Pasarelas de Pago: Mercado Pago (LATAM PEN) + PayPal Orders v2 (EE. UU./Canadá/Europa USD)
  registerPaymentRoutes(app, {
    gateway: new HttpMercadoPagoGateway(env.MP_ACCESS_TOKEN, env.MP_SANDBOX),
    paypalGateway: new HttpPayPalGateway(
      env.PAYPAL_CLIENT_ID,
      env.PAYPAL_CLIENT_SECRET,
      env.PAYPAL_SANDBOX
    ),
    store: new SupabasePaymentStore(supabase),
    whatsappProvider: provider,
    sessionSecret: env.SESSION_SECRET,
    isProduction: env.NODE_ENV === 'production',
    appPublicUrl: env.APP_PUBLIC_URL,
    webhookSecret: env.MP_WEBHOOK_SECRET,
    familyService,
  });

  // Solo inicia el scheduler si PROACTIVE_FOLLOWUP_ENABLED=true y META_WA_TEMPLATE_GENERAL está definida
  proactiveService.startScheduler();

  const shutdown = async () => {
    proactiveService.stopScheduler();
    debouncer.dispose();
    await app.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await app.listen({ port: env.PORT, host: env.HOST });
}

bootstrap().catch((err) => {
  console.error('Error fatal al iniciar el servidor:', err);
  process.exit(1);
});
