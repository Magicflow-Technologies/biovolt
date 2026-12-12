import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  AGENT_DIR: z.string().default('./agent'),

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

  EVOLUTION_API_URL: z.string().optional().default(''),
  EVOLUTION_API_KEY: z.string().optional().default(''),
  EVOLUTION_INSTANCE_NAME: z.string().optional().default(''),
  EVOLUTION_WEBHOOK_SECRET: z.string().optional().default(''),

  DEBOUNCE_WINDOW_MS: z.coerce.number().int().min(0).max(15000).default(4000),
  MONTHLY_QUOTA_PLAN_BASICO: z.coerce.number().int().positive().default(300),
  MONTHLY_QUOTA_PLAN_FAMILIAR: z.coerce.number().int().positive().default(300),
  LEAD_MAX_MESSAGES: z.coerce.number().int().positive().default(5),
  CONVERSATION_HISTORY_LIMIT: z.coerce.number().int().min(2).max(20).default(12),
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
