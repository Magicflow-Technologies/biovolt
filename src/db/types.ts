import type { LabFlagCode, PrimarySkillId, SecondarySkillId } from '../config/constants.js';

export type UserStatus =
  | 'LEAD'
  | 'ONBOARDING'
  | 'ACTIVO_FASE_1'
  | 'ACTIVO_FASE_2'
  | 'ACTIVO_FASE_3'
  | 'PAUSADO'
  | 'BLOQUEADO_ROJO';

export type TrafficLight = 'VERDE' | 'AMARILLO' | 'ROJO';

export type SubscriptionStatus = 'NONE' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'EXPIRED';

export type PlanType = 'LEAD_FREE' | 'PLAN_BASICO' | 'PLAN_FAMILIAR';

export type PeruRegion = 'Costa' | 'Sierra' | 'Selva';

export type DietIntensity = 'ESTRICTO' | 'MODERADO' | 'LEVE';

export type WorkRoutine = 'OFICINA' | 'CALLE_OBRA' | 'MIXTO';

export type CookingMode = 'OLLA_FAMILIAR' | 'COCINA_SEPARADA' | 'MENU_CALLE';

export type RouterUrgency = 'LOW' | 'MEDIUM' | 'RED_FLAG';

export type MediaType = 'text' | 'audio' | 'image_lab_ephemeral' | 'pdf_lab_ephemeral';

export interface UserRecord {
  id: string;
  phone_number: string;
  full_name: string | null;
  email?: string | null;
  password_hash?: string | null;
  status: UserStatus;
  traffic_light: TrafficLight;
  phase_started_at: string | null;
  next_evaluation_at: string | null;
  baseline_locked: boolean;
  lead_message_count: number;
  plan_type: PlanType;
  subscription_status: SubscriptionStatus;
  subscription_expires_at: string | null;
  monthly_message_count: number;
  quota_reset_at: string;
  created_at: string;
  updated_at: string;
}

export interface PendingProfileConfirmation {
  id: string;
  kind: 'baseline_condition' | 'lab_flag';
  value: string;
  label: string;
  source: 'conversation' | 'ephemeral_lab';
  proposed_at: string;
}

export interface BiologicalProfileRecord {
  id: string;
  user_id: string;
  age: number | null;
  sex: 'M' | 'F' | 'OTRO' | null;
  country?: string | null;
  region_peru: PeruRegion | null;
  weight_kg?: number | null;
  waist_reference?: string | null;
  diet_intensity?: DietIntensity | null;
  work_routine?: WorkRoutine | null;
  cooking_mode?: CookingMode | null;
  sleep_quality_score?: number | null;
  wakes_up_3am?: boolean | null;
  afternoon_energy_score?: number | null;
  conversation_summary?: string | null;
  baseline_conditions: string[];
  medications: string[];
  dietary_preferences: Record<string, unknown>;
  current_goals: string | null;
  pending_profile_confirmations: PendingProfileConfirmation[];
  created_at: string;
  updated_at: string;
}

export interface ProfileMetricsAndMemoryPatch {
  weight_kg?: number | null;
  waist_reference?: string | null;
  diet_intensity?: DietIntensity | null;
  work_routine?: WorkRoutine | null;
  cooking_mode?: CookingMode | null;
  sleep_quality_score?: number | null;
  wakes_up_3am?: boolean | null;
  afternoon_energy_score?: number | null;
  conversation_summary?: string | null;
}

export interface UserMetricsHistoryRecord {
  id: string;
  user_id: string;
  weight_kg: number | null;
  waist_reference: string | null;
  sleep_quality_score: number | null;
  wakes_up_3am: boolean | null;
  afternoon_energy_score: number | null;
  recorded_at: string;
}

export interface UserLabFlagRecord {
  id: string;
  user_id: string;
  flag_code: LabFlagCode;
  confirmed_by_user: true;
  recorded_at: string;
}

export interface ConversationMessageRecord {
  id: string;
  user_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  media_type: MediaType;
  wa_message_id: string | null;
  created_at: string;
}

export interface AgentAuditLogInput {
  user_id: string;
  conversation_message_id?: string | null;
  loaded_primary_skills: PrimarySkillId[];
  loaded_secondary_skills: SecondarySkillId[];
  router_urgency: RouterUrgency;
  guardrails_triggered: string[];
  prompt_tokens: number;
  cached_prompt_tokens: number;
  completion_tokens: number;
  latency_ms: number;
  white_label_sanitized: boolean;
}

export interface UserContextBundle {
  user: UserRecord;
  profile: BiologicalProfileRecord;
  labFlags: LabFlagCode[];
  recentMessages: ConversationMessageRecord[];
}
