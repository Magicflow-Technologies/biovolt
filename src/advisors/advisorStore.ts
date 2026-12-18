import {
  resolveEffectiveChecklist,
  type LearningProgressSummary,
} from '../agent/memory/learningChecklist.js';
import type { AppSupabaseClient } from '../db/supabaseClient.js';
import type {
  AvailableCookingTime,
  BaseStaplesStatus,
  BreakfastHabit,
  CookingMode,
  DailyWaterIntake,
  LearningChecklistMap,
  PeruRegion,
  PreferredCookingFat,
  PriorDietExperience,
  TrafficLight,
  UserRecord,
  UserStatus,
  WorkRoutine,
} from '../db/types.js';

export type OnboardingCallStatus = 'PENDIENTE' | 'NO_CONTESTO' | 'REAGENDAR' | 'COMPLETADA';

export interface AdvisorRecord {
  id: string;
  full_name: string;
  email: string;
  password_hash: string;
  whatsapp_number: string | null;
  active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicAdvisorRecord {
  id: string;
  fullName: string;
  email: string;
  whatsappNumber: string | null;
  active: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdvisorQueueClient {
  userId: string;
  fullName: string;
  phoneNumber: string;
  email: string | null;
  status: UserStatus;
  trafficLight: TrafficLight;
  planType: string;
  subscriptionStatus: string;
  createdAt: string;
  lastUserMessageAt: string | null;
  neverChatted: boolean;
  inactiveDays: number;
  // Perfil biológico (sin valores crudos de laboratorio)
  age: number | null;
  sex: 'M' | 'F' | 'OTRO' | null;
  country: string | null;
  regionPeru: PeruRegion | null;
  weightKg: number | null;
  heightCm: number | null;
  bmi: number | null;
  currentGoals: string | null;
  workRoutine: WorkRoutine | null;
  cookingMode: CookingMode | null;
  availableCookingTime: AvailableCookingTime | null;
  breakfastHabit: BreakfastHabit | null;
  dailyWaterIntake: DailyWaterIntake | null;
  mealsPerDay: number | null;
  mealSchedule: string | null;
  priorDietExperience: PriorDietExperience | null;
  preferredCookingFat: PreferredCookingFat | null;
  baseStaplesStatus: BaseStaplesStatus | null;
  baselineConditions: string[];
  otherConditionsText: string | null;
  medications: string[];
  aiIntakeSummary: string | null;
  conversationSummary: string | null;
  learningProgress?: LearningProgressSummary;
  // Estado y trazabilidad de llamada
  onboardingCallStatus: OnboardingCallStatus;
  onboardingCallNotes: string | null;
  onboardingCallAdvisorName: string | null;
  onboardingCallAt: string | null;
  onboardingSpeechCache: string | null;
  onboardingSpeechUpdatedAt: string | null;
}

export interface AdvisorStore {
  listAdvisors(): Promise<PublicAdvisorRecord[]>;
  getAdvisorById(id: string): Promise<AdvisorRecord | null>;
  getAdvisorByEmail(email: string): Promise<AdvisorRecord | null>;
  createAdvisor(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    whatsappNumber?: string | null;
  }): Promise<PublicAdvisorRecord>;
  updateAdvisor(
    id: string,
    patch: {
      fullName?: string;
      whatsappNumber?: string | null;
      active?: boolean;
      passwordHash?: string;
    }
  ): Promise<PublicAdvisorRecord>;
  touchAdvisorLogin(id: string): Promise<void>;
  listOnboardingCallQueue(): Promise<AdvisorQueueClient[]>;
  getClientForAdvisor(userId: string): Promise<AdvisorQueueClient | null>;
  saveOnboardingSpeech(userId: string, speechText: string): Promise<void>;
  updateOnboardingCallOutcome(
    userId: string,
    input: {
      status: OnboardingCallStatus;
      notes: string | null;
      advisorId: string | null;
      advisorName: string;
    }
  ): Promise<void>;
}

export function toPublicAdvisor(rec: AdvisorRecord): PublicAdvisorRecord {
  return {
    id: rec.id,
    fullName: rec.full_name,
    email: rec.email,
    whatsappNumber: rec.whatsapp_number ?? null,
    active: Boolean(rec.active),
    lastLoginAt: rec.last_login_at ?? null,
    createdAt: rec.created_at,
  };
}

function normalizeCallStatus(raw: unknown): OnboardingCallStatus {
  if (raw === 'NO_CONTESTO' || raw === 'REAGENDAR' || raw === 'COMPLETADA') {
    return raw;
  }
  return 'PENDIENTE';
}

function mapQueueRow(
  user: UserRecord,
  prof: Record<string, unknown> | undefined,
  lastUserMessageAt: string | null
): AdvisorQueueClient {
  const refMs = Date.parse(lastUserMessageAt ?? user.created_at);
  const inactiveDays = Number.isNaN(refMs)
    ? 0
    : Math.max(0, Math.floor((Date.now() - refMs) / 86_400_000));

  return {
    userId: user.id,
    fullName: user.full_name ?? 'Sin nombre',
    phoneNumber: user.phone_number,
    email: user.email ?? null,
    status: user.status,
    trafficLight: user.traffic_light,
    planType: user.plan_type,
    subscriptionStatus: user.subscription_status,
    createdAt: user.created_at,
    lastUserMessageAt,
    neverChatted: !lastUserMessageAt,
    inactiveDays,
    age: typeof prof?.age === 'number' ? prof.age : null,
    sex: (prof?.sex as 'M' | 'F' | 'OTRO' | null) ?? null,
    country: (prof?.country as string | null) ?? null,
    regionPeru: (prof?.region_peru as PeruRegion | null) ?? null,
    weightKg: typeof prof?.weight_kg === 'number' ? prof.weight_kg : null,
    heightCm: typeof prof?.height_cm === 'number' ? prof.height_cm : null,
    bmi: typeof prof?.bmi === 'number' ? prof.bmi : null,
    currentGoals: (prof?.current_goals as string | null) ?? null,
    workRoutine: (prof?.work_routine as WorkRoutine | null) ?? null,
    cookingMode: (prof?.cooking_mode as CookingMode | null) ?? null,
    availableCookingTime: (prof?.available_cooking_time as AvailableCookingTime | null) ?? null,
    breakfastHabit: (prof?.breakfast_habit as BreakfastHabit | null) ?? null,
    dailyWaterIntake: (prof?.daily_water_intake as DailyWaterIntake | null) ?? null,
    mealsPerDay: typeof prof?.meals_per_day === 'number' ? prof.meals_per_day : null,
    mealSchedule: (prof?.meal_schedule as string | null) ?? null,
    priorDietExperience: (prof?.prior_diet_experience as PriorDietExperience | null) ?? null,
    preferredCookingFat: (prof?.preferred_cooking_fat as PreferredCookingFat | null) ?? null,
    baseStaplesStatus: (prof?.base_staples_status as BaseStaplesStatus | null) ?? null,
    baselineConditions: Array.isArray(prof?.baseline_conditions)
      ? (prof.baseline_conditions as string[])
      : [],
    otherConditionsText: (prof?.other_conditions_text as string | null) ?? null,
    medications: Array.isArray(prof?.medications) ? (prof.medications as string[]) : [],
    aiIntakeSummary: (prof?.ai_intake_summary as string | null) ?? null,
    conversationSummary: (prof?.conversation_summary as string | null) ?? null,
    learningProgress: resolveEffectiveChecklist({
      rawChecklist: (prof?.learning_checklist as LearningChecklistMap | null) ?? null,
      baselineConditions: Array.isArray(prof?.baseline_conditions)
        ? (prof.baseline_conditions as string[])
        : [],
      trafficLight: user.traffic_light,
    }),
    onboardingCallStatus: normalizeCallStatus(prof?.onboarding_call_status),
    onboardingCallNotes: (prof?.onboarding_call_notes as string | null) ?? null,
    onboardingCallAdvisorName: (prof?.onboarding_call_advisor_name as string | null) ?? null,
    onboardingCallAt: (prof?.onboarding_call_at as string | null) ?? null,
    onboardingSpeechCache: (prof?.onboarding_speech_cache as string | null) ?? null,
    onboardingSpeechUpdatedAt: (prof?.onboarding_speech_updated_at as string | null) ?? null,
  };
}

export class SupabaseAdvisorStore implements AdvisorStore {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async listAdvisors(): Promise<PublicAdvisorRecord[]> {
    const { data, error } = await this.supabase
      .from('advisors')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      throw new Error(`Error listando asesoras: ${error.message}`);
    }
    return ((data ?? []) as AdvisorRecord[]).map(toPublicAdvisor);
  }

  async getAdvisorById(id: string): Promise<AdvisorRecord | null> {
    const { data, error } = await this.supabase
      .from('advisors')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as AdvisorRecord | null) ?? null;
  }

  async getAdvisorByEmail(email: string): Promise<AdvisorRecord | null> {
    const clean = email.trim().toLowerCase();
    const { data, error } = await this.supabase
      .from('advisors')
      .select('*')
      .eq('email', clean)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as AdvisorRecord | null) ?? null;
  }

  async createAdvisor(input: {
    fullName: string;
    email: string;
    passwordHash: string;
    whatsappNumber?: string | null;
  }): Promise<PublicAdvisorRecord> {
    const cleanEmail = input.email.trim().toLowerCase();
    const { data, error } = await this.supabase
      .from('advisors')
      .insert({
        full_name: input.fullName.trim(),
        email: cleanEmail,
        password_hash: input.passwordHash,
        whatsapp_number: input.whatsappNumber?.trim() || null,
        active: true,
      })
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error('Ya existe una asesora registrada con ese correo electrónico.');
      }
      throw new Error(`Error creando asesora: ${error.message}`);
    }
    return toPublicAdvisor(data as AdvisorRecord);
  }

  async updateAdvisor(
    id: string,
    patch: {
      fullName?: string;
      whatsappNumber?: string | null;
      active?: boolean;
      passwordHash?: string;
    }
  ): Promise<PublicAdvisorRecord> {
    const fields: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.fullName !== undefined) fields.full_name = patch.fullName.trim();
    if (patch.whatsappNumber !== undefined) {
      fields.whatsapp_number = patch.whatsappNumber?.trim() || null;
    }
    if (patch.active !== undefined) fields.active = patch.active;
    if (patch.passwordHash !== undefined) fields.password_hash = patch.passwordHash;

    const { data, error } = await this.supabase
      .from('advisors')
      .update(fields)
      .eq('id', id)
      .select('*')
      .single();

    if (error) throw new Error(`Error actualizando asesora: ${error.message}`);
    return toPublicAdvisor(data as AdvisorRecord);
  }

  async touchAdvisorLogin(id: string): Promise<void> {
    await this.supabase
      .from('advisors')
      .update({ last_login_at: new Date().toISOString() })
      .eq('id', id);
  }

  async listOnboardingCallQueue(): Promise<AdvisorQueueClient[]> {
    const [usersRes, profilesRes, lastMsgsRes] = await Promise.all([
      this.supabase
        .from('users')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(400),
      this.supabase.from('biological_profiles').select('*'),
      this.supabase
        .from('conversation_messages')
        .select('user_id, created_at')
        .eq('role', 'user')
        .order('created_at', { ascending: false })
        .limit(2000),
    ]);

    if (usersRes.error) throw new Error(usersRes.error.message);
    if (profilesRes.error) throw new Error(profilesRes.error.message);
    if (lastMsgsRes.error) throw new Error(lastMsgsRes.error.message);

    const profileMap = new Map<string, Record<string, unknown>>();
    for (const p of profilesRes.data ?? []) {
      profileMap.set(String(p.user_id), p as Record<string, unknown>);
    }

    const lastMsgMap = new Map<string, string>();
    for (const m of lastMsgsRes.data ?? []) {
      const uid = String(m.user_id);
      if (!lastMsgMap.has(uid) && m.created_at) {
        lastMsgMap.set(uid, String(m.created_at));
      }
    }

    const rows = ((usersRes.data ?? []) as UserRecord[]).map((u) =>
      mapQueueRow(u, profileMap.get(u.id), lastMsgMap.get(u.id) ?? null)
    );

    const priorityRank: Record<OnboardingCallStatus, number> = {
      PENDIENTE: 0,
      REAGENDAR: 1,
      NO_CONTESTO: 2,
      COMPLETADA: 3,
    };

    rows.sort((a, b) => {
      const diff = priorityRank[a.onboardingCallStatus] - priorityRank[b.onboardingCallStatus];
      if (diff !== 0) return diff;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt);
    });

    return rows;
  }

  async getClientForAdvisor(userId: string): Promise<AdvisorQueueClient | null> {
    const [userRes, profileRes, lastMsgRes] = await Promise.all([
      this.supabase.from('users').select('*').eq('id', userId).maybeSingle(),
      this.supabase.from('biological_profiles').select('*').eq('user_id', userId).maybeSingle(),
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

    return mapQueueRow(
      userRes.data as UserRecord,
      (profileRes.data as Record<string, unknown> | null) ?? undefined,
      (lastMsgRes.data?.created_at as string | null) ?? null
    );
  }

  async saveOnboardingSpeech(userId: string, speechText: string): Promise<void> {
    const { error } = await this.supabase
      .from('biological_profiles')
      .update({
        onboarding_speech_cache: speechText,
        onboarding_speech_updated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);

    if (error) throw new Error(`Error guardando speech en perfil: ${error.message}`);
  }

  async updateOnboardingCallOutcome(
    userId: string,
    input: {
      status: OnboardingCallStatus;
      notes: string | null;
      advisorId: string | null;
      advisorName: string;
    }
  ): Promise<void> {
    const { error } = await this.supabase
      .from('biological_profiles')
      .update({
        onboarding_call_status: input.status,
        onboarding_call_notes: input.notes?.trim() || null,
        onboarding_call_advisor_id: input.advisorId,
        onboarding_call_advisor_name: input.advisorName.trim(),
        onboarding_call_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);

    if (error) throw new Error(`Error guardando seguimiento de llamada: ${error.message}`);
  }
}
