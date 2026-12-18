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

export type AvailableCookingTime = 'MENOS_10_MIN' | '15_20_MIN' | 'CON_TIEMPO';

export type BreakfastHabit = 'EN_CASA' | 'EN_CALLE' | 'NO_DESAYUNA';

export type DailyWaterIntake = 'MENOS_3_VASOS' | '4_A_6_VASOS' | 'MAS_DE_2L';

export type PriorDietExperience = 'NUEVO_FASE_1' | '2_A_4_SEMANAS' | 'MAS_DE_1_MES_FASE_2';

export type PreferredCookingFat =
  | 'MANTECA_CERDO'
  | 'ACEITE_COCO'
  | 'ACEITE_OLIVA'
  | 'MANTEQUILLA_REAL';

export type BaseStaplesStatus = 'DISPONIBLE' | 'POR_CONSEGUIR';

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

export type LearningConceptId =
  | 'receta_suero'
  | 'grasas_reales_vs_malas'
  | 'cero_cena_y_caldo_7pm'
  | 'falsa_hambre_adiccion_carbos'
  | 'alimentos_falsamente_saludables'
  | 'logistica_almuerzo';

export type LearningConceptStatus = 'PENDIENTE' | 'EXPLICADO' | 'NO_APLICA';

export interface LearningConceptEntry {
  status: LearningConceptStatus;
  explained_at?: string | null;
}

export type LearningChecklistMap = Partial<Record<LearningConceptId, LearningConceptEntry>>;

export interface BiologicalProfileRecord {
  id: string;
  user_id: string;
  age: number | null;
  birth_date?: string | null;
  sex: 'M' | 'F' | 'OTRO' | null;
  country?: string | null;
  region_peru: PeruRegion | null;
  weight_kg?: number | null;
  height_cm?: number | null;
  bmi?: number | null;
  waist_reference?: string | null;
  diet_intensity?: DietIntensity | null;
  work_routine?: WorkRoutine | null;
  cooking_mode?: CookingMode | null;
  available_cooking_time?: AvailableCookingTime | null;
  breakfast_habit?: BreakfastHabit | null;
  daily_water_intake?: DailyWaterIntake | null;
  meals_per_day?: number | null;
  meal_schedule?: string | null;
  prior_diet_experience?: PriorDietExperience | null;
  preferred_cooking_fat?: PreferredCookingFat | null;
  base_staples_status?: BaseStaplesStatus | null;
  other_conditions_text?: string | null;
  ai_intake_summary?: string | null;
  sleep_quality_score?: number | null;
  wakes_up_3am?: boolean | null;
  afternoon_energy_score?: number | null;
  conversation_summary?: string | null;
  onboarding_call_status?: 'PENDIENTE' | 'NO_CONTESTO' | 'REAGENDAR' | 'COMPLETADA' | null;
  onboarding_call_notes?: string | null;
  onboarding_call_advisor_id?: string | null;
  onboarding_call_advisor_name?: string | null;
  onboarding_call_at?: string | null;
  onboarding_speech_cache?: string | null;
  onboarding_speech_updated_at?: string | null;
  learning_checklist?: LearningChecklistMap | null;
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
  learning_checklist?: LearningChecklistMap | null;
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
