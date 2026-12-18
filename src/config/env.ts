import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  AGENT_DIR: z.string().default('./agent'),
  WEB_DIR: z.string().default('./web'),

  DEEPSEEK_API_KEY: z.string().min(1).default('test-key'),
  DEEPSEEK_BASE_URL: z.string().url().default('https://api.deepseek.com'),
  DEEPSEEK_MODEL: z.string().default('deepseek-chat'),

  WHISPER_API_KEY: z.string().optional().default(''),
  WHISPER_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  WHISPER_MODEL: z.string().default('whisper-1'),

  SUPABASE_URL: z.string().url().default('https://example.supabase.co'),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).default('test-service-role-key'),
  SUPABASE_SCHEMA: z.string().min(1).default('biovolt_bd'),

  WHATSAPP_PROVIDER: z.enum(['meta', 'evolution']).default('meta'),

  META_WA_VERIFY_TOKEN: z.string().default('verify-token'),
  META_WA_APP_SECRET: z.string().default('app-secret'),
  META_WA_ACCESS_TOKEN: z.string().default('access-token'),
  META_WA_PHONE_NUMBER_ID: z.string().default('phone-number-id'),
  META_WA_API_VERSION: z.string().default('v21.0'),
  META_WA_TEMPLATE_LANG: z.string().default('es'),
  META_WA_TEMPLATE_WELCOME: z.string().optional().default(''),
  META_WA_TEMPLATE_TRIAL_ENDED: z.string().optional().default(''),
  META_WA_TEMPLATE_GENERAL: z.string().optional().default(''),

  // Seguimiento proactivo automático (APAGADO por defecto hasta que decidas activarlo)
  PROACTIVE_FOLLOWUP_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  PROACTIVE_INACTIVE_DAYS: z.coerce.number().int().min(1).max(30).default(3),
  PROACTIVE_COOLDOWN_DAYS: z.coerce.number().int().min(1).max(30).default(5),
  PROACTIVE_SEND_HOUR_PERU: z.coerce.number().int().min(0).max(23).default(10),
  PROACTIVE_CHECK_INTERVAL_MINUTES: z.coerce.number().int().min(5).max(720).default(60),

  EVOLUTION_API_URL: z.string().optional().default(''),
  EVOLUTION_API_KEY: z.string().optional().default(''),
  EVOLUTION_INSTANCE_NAME: z.string().optional().default(''),
  EVOLUTION_WEBHOOK_SECRET: z.string().optional().default(''),

  // Reglas operativas
  DEBOUNCE_WINDOW_MS: z.coerce.number().int().min(0).max(15000).default(4000),
  MONTHLY_QUOTA_PLAN_BASICO: z.coerce.number().int().positive().default(300),
  MONTHLY_QUOTA_PLAN_FAMILIAR: z.coerce.number().int().positive().default(300),
  LEAD_MAX_MESSAGES: z.coerce.number().int().positive().default(5),
  CONVERSATION_HISTORY_LIMIT: z.coerce.number().int().min(2).max(20).default(12),

  // Filtro de registro previo en Web (0 tokens para no registrados)
  REQUIRE_WEB_REGISTRATION: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  WEB_REGISTRATION_URL: z.string().url().default('https://biovolt.dashbportal.com/registro'),
  PAYMENT_LINK_URL: z.string().url().default('https://biovolt.dashbportal.com/app'),
  APP_PUBLIC_URL: z.string().url().default('https://biovolt.dashbportal.com'),
  WHATSAPP_BOT_NUMBER: z.string().default('51954750523'),
  SUPPORT_WHATSAPP_NUMBER: z.string().default('51941523331'),
  PLAN_BASICO_PRICE_LABEL: z.string().default('S/ 35 / mes (antes S/ 40 · ~$10 USD)'),
  PLAN_FAMILIAR_PRICE_LABEL: z
    .string()
    .default('S/ 69 / mes (hasta 3 números · S/ 23 c/u)'),

  // Mercado Pago Checkout Pro (LATAM - PEN)
  MP_ACCESS_TOKEN: z.string().optional().default(''),
  MP_WEBHOOK_SECRET: z.string().optional().default(''),
  MP_SANDBOX: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),

  // PayPal Orders API v2 (EE. UU., Canadá y Europa - USD: $15 / $42 / $30)
  // Dejar vacío hasta activar tu cuenta PayPal Developer
  PAYPAL_CLIENT_ID: z.string().optional().default(''),
  PAYPAL_CLIENT_SECRET: z.string().optional().default(''),
  PAYPAL_SANDBOX: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),

  // Portal de usuario (/app) y Panel de Administración (/admin)
  ADMIN_PASSWORD: z.string().min(6).default('biovolt-admin-change-me'),
  SESSION_SECRET: z.string().min(16).default('biovolt-session-secret-change-in-prod-2026'),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
