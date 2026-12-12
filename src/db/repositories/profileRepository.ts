import type { AppSupabaseClient } from '../supabaseClient.js';
import type { BiologicalProfileRecord, PendingProfileConfirmation } from '../types.js';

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
}
