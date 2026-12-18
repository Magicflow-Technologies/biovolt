import type { AppSupabaseClient } from '../supabaseClient.js';
import type {
  BiologicalProfileRecord,
  PendingProfileConfirmation,
  ProfileMetricsAndMemoryPatch,
} from '../types.js';

export interface ProfileRepository {
  getOrCreateByUserId(userId: string): Promise<BiologicalProfileRecord>;
  setPendingConfirmations(
    userId: string,
    confirmations: PendingProfileConfirmation[]
  ): Promise<BiologicalProfileRecord>;
  appendConfirmedBaselineConditions(
    userId: string,
    newConditions: string[]
  ): Promise<BiologicalProfileRecord>;
  updateMetricsAndMemory(
    userId: string,
    patch: ProfileMetricsAndMemoryPatch
  ): Promise<BiologicalProfileRecord>;
}

export class SupabaseProfileRepository implements ProfileRepository {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async getOrCreateByUserId(userId: string): Promise<BiologicalProfileRecord> {
    const { data, error } = await this.supabase
      .from('biological_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      throw new Error(`Error leyendo biological_profiles: ${error.message}`);
    }

    if (data) {
      return {
        ...(data as BiologicalProfileRecord),
        baseline_conditions: data.baseline_conditions ?? [],
        medications: data.medications ?? [],
        dietary_preferences: data.dietary_preferences ?? {},
        pending_profile_confirmations: Array.isArray(data.pending_profile_confirmations)
          ? (data.pending_profile_confirmations as PendingProfileConfirmation[])
          : [],
      };
    }

    const { data: created, error: createError } = await this.supabase
      .from('biological_profiles')
      .insert({ user_id: userId })
      .select('*')
      .single();

    if (createError) {
      throw new Error(`Error creando biological_profiles: ${createError.message}`);
    }

    return {
      ...(created as BiologicalProfileRecord),
      baseline_conditions: created.baseline_conditions ?? [],
      medications: created.medications ?? [],
      dietary_preferences: created.dietary_preferences ?? {},
      pending_profile_confirmations: [],
    };
  }

  async setPendingConfirmations(
    userId: string,
    confirmations: PendingProfileConfirmation[]
  ): Promise<BiologicalProfileRecord> {
    const { data, error } = await this.supabase
      .from('biological_profiles')
      .update({ pending_profile_confirmations: confirmations })
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error actualizando pending_profile_confirmations: ${error.message}`);
    }
    return data as BiologicalProfileRecord;
  }

  async appendConfirmedBaselineConditions(
    userId: string,
    newConditions: string[]
  ): Promise<BiologicalProfileRecord> {
    const profile = await this.getOrCreateByUserId(userId);
    const merged = Array.from(
      new Set([...profile.baseline_conditions, ...newConditions.map((c) => c.trim().toLowerCase())])
    );

    const { data, error } = await this.supabase
      .from('biological_profiles')
      .update({ baseline_conditions: merged })
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error guardando baseline_conditions confirmadas: ${error.message}`);
    }
    return data as BiologicalProfileRecord;
  }

  async updateMetricsAndMemory(
    userId: string,
    patch: ProfileMetricsAndMemoryPatch
  ): Promise<BiologicalProfileRecord> {
    const updateFields: Record<string, unknown> = {};
    if (patch.weight_kg !== undefined && patch.weight_kg !== null) {
      updateFields.weight_kg = patch.weight_kg;
    }
    if (patch.waist_reference !== undefined && patch.waist_reference !== null && patch.waist_reference.trim()) {
      updateFields.waist_reference = patch.waist_reference.trim();
    }
    if (patch.diet_intensity !== undefined && patch.diet_intensity !== null) {
      updateFields.diet_intensity = patch.diet_intensity;
    }
    if (patch.work_routine !== undefined && patch.work_routine !== null) {
      updateFields.work_routine = patch.work_routine;
    }
    if (patch.cooking_mode !== undefined && patch.cooking_mode !== null) {
      updateFields.cooking_mode = patch.cooking_mode;
    }
    if (patch.sleep_quality_score !== undefined && patch.sleep_quality_score !== null) {
      updateFields.sleep_quality_score = patch.sleep_quality_score;
    }
    if (patch.wakes_up_3am !== undefined && patch.wakes_up_3am !== null) {
      updateFields.wakes_up_3am = patch.wakes_up_3am;
    }
    if (patch.afternoon_energy_score !== undefined && patch.afternoon_energy_score !== null) {
      updateFields.afternoon_energy_score = patch.afternoon_energy_score;
    }
    if (patch.conversation_summary !== undefined && patch.conversation_summary !== null && patch.conversation_summary.trim()) {
      updateFields.conversation_summary = patch.conversation_summary.trim().slice(0, 800);
    }
    if (patch.learning_checklist !== undefined && patch.learning_checklist !== null) {
      updateFields.learning_checklist = patch.learning_checklist;
    }

    if (Object.keys(updateFields).length === 0) {
      return this.getOrCreateByUserId(userId);
    }

    const { data, error } = await this.supabase
      .from('biological_profiles')
      .update(updateFields)
      .eq('user_id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error actualizando métricas/memoria de biological_profiles: ${error.message}`);
    }

    // Si hay alguna métrica física/de seguimiento nueva, guardar snapshot en user_metrics_history
    const hasHistoryMetric =
      updateFields.weight_kg !== undefined ||
      updateFields.waist_reference !== undefined ||
      updateFields.sleep_quality_score !== undefined ||
      updateFields.wakes_up_3am !== undefined ||
      updateFields.afternoon_energy_score !== undefined;

    if (hasHistoryMetric) {
      const { error: histErr } = await this.supabase.from('user_metrics_history').insert({
        user_id: userId,
        weight_kg: (updateFields.weight_kg as number | undefined) ?? null,
        waist_reference: (updateFields.waist_reference as string | undefined) ?? null,
        sleep_quality_score: (updateFields.sleep_quality_score as number | undefined) ?? null,
        wakes_up_3am: (updateFields.wakes_up_3am as boolean | undefined) ?? null,
        afternoon_energy_score: (updateFields.afternoon_energy_score as number | undefined) ?? null,
      });
      if (histErr) {
        // No romper la actualización principal si falla el historial
        console.error('Error guardando snapshot en user_metrics_history:', histErr.message);
      }
    }

    return data as BiologicalProfileRecord;
  }
}
