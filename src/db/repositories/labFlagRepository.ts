import { normalizeLabFlagCode, type LabFlagCode } from '../../config/constants.js';
import type { AppSupabaseClient } from '../supabaseClient.js';

export interface LabFlagRepository {
  getConfirmedFlagsByUserId(userId: string): Promise<LabFlagCode[]>;
  saveConfirmedLabFlags(
    userId: string,
    flagCodes: LabFlagCode[],
    confirmedByUser: true
  ): Promise<LabFlagCode[]>;
  recordSuggestedLabCategory(
    normalizedKey: string,
    suggestedName: string,
    contextHint?: string
  ): Promise<void>;
}

export class SupabaseLabFlagRepository implements LabFlagRepository {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async getConfirmedFlagsByUserId(userId: string): Promise<LabFlagCode[]> {
    const { data, error } = await this.supabase
      .from('user_lab_flags')
      .select('flag_code')
      .eq('user_id', userId)
      .eq('confirmed_by_user', true);

    if (error) {
      throw new Error(`Error leyendo user_lab_flags: ${error.message}`);
    }

    const flags: LabFlagCode[] = [];
    for (const row of data ?? []) {
      const normalized = normalizeLabFlagCode(String(row.flag_code));
      if (normalized) {
        flags.push(normalized);
      }
    }
    return flags;
  }

  async saveConfirmedLabFlags(
    userId: string,
    flagCodes: LabFlagCode[],
    confirmedByUser: true
  ): Promise<LabFlagCode[]> {
    if (!confirmedByUser) {
      throw new Error('Violación RF-05: no se pueden guardar user_lab_flags sin confirmación expresa.');
    }

    const uniqueValid = Array.from(
      new Set(
        flagCodes
          .map((code) => normalizeLabFlagCode(code))
          .filter((code): code is LabFlagCode => code !== null)
      )
    );

    if (uniqueValid.length === 0) {
      return [];
    }

    const rows = uniqueValid.map((flag_code) => ({
      user_id: userId,
      flag_code,
      confirmed_by_user: true as const,
      recorded_at: new Date().toISOString(),
    }));

    const { error } = await this.supabase
      .from('user_lab_flags')
      .upsert(rows, { onConflict: 'user_id,flag_code' });

    if (error) {
      throw new Error(`Error guardando user_lab_flags confirmados: ${error.message}`);
    }

    return uniqueValid;
  }

  async recordSuggestedLabCategory(
    normalizedKey: string,
    suggestedName: string,
    contextHint?: string
  ): Promise<void> {
    const { error } = await this.supabase.rpc('record_suggested_lab_category', {
      p_normalized_key: normalizedKey,
      p_suggested_name: suggestedName,
      p_context_hint: contextHint ?? null,
    });

    if (error) {
      throw new Error(`Error registrando suggested_lab_categories: ${error.message}`);
    }
  }
}
