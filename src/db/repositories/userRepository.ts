import type { AppSupabaseClient } from '../supabaseClient.js';
import type { TrafficLight, UserRecord, UserStatus } from '../types.js';

export interface QuotaCheckResult {
  allowed: boolean;
  currentCount: number;
  quotaResetAt: string;
}

export interface UserRepository {
  findByPhone(phoneNumber: string): Promise<UserRecord | null>;
  findOrCreateByPhone(phoneNumber: string, fullName?: string): Promise<UserRecord>;
  updateTrafficLightAndStatus(
    userId: string,
    updates: { traffic_light?: TrafficLight; status?: UserStatus }
  ): Promise<UserRecord>;
  completeOnboarding(userId: string): Promise<UserRecord>;
  incrementLeadMessageCount(userId: string): Promise<number>;
  consumeMonthlyQuota(userId: string, monthlyLimit: number): Promise<QuotaCheckResult>;
}

export class SupabaseUserRepository implements UserRepository {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async findByPhone(phoneNumber: string): Promise<UserRecord | null> {
    const { data, error } = await this.supabase
      .from('users')
      .select('*')
      .eq('phone_number', phoneNumber)
      .maybeSingle();

    if (error) {
      throw new Error(`Error buscando usuario por teléfono: ${error.message}`);
    }
    return data as UserRecord | null;
  }

  async findOrCreateByPhone(phoneNumber: string, fullName?: string): Promise<UserRecord> {
    const existing = await this.findByPhone(phoneNumber);
    if (existing) {
      return existing;
    }

    const { data, error } = await this.supabase
      .from('users')
      .insert({
        phone_number: phoneNumber,
        full_name: fullName ?? null,
        status: 'LEAD',
        traffic_light: 'VERDE',
      })
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error creando usuario: ${error.message}`);
    }

    const created = data as UserRecord;

    // Garantizar relación 1:1 con biological_profiles
    const { error: profileError } = await this.supabase
      .from('biological_profiles')
      .upsert({ user_id: created.id }, { onConflict: 'user_id' });

    if (profileError) {
      throw new Error(`Error inicializando ficha biológica: ${profileError.message}`);
    }

    return created;
  }

  async updateTrafficLightAndStatus(
    userId: string,
    updates: { traffic_light?: TrafficLight; status?: UserStatus }
  ): Promise<UserRecord> {
    const { data, error } = await this.supabase
      .from('users')
      .update(updates)
      .eq('id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error actualizando estado/semáforo del usuario: ${error.message}`);
    }
    return data as UserRecord;
  }

  async completeOnboarding(userId: string): Promise<UserRecord> {
    const { data, error } = await this.supabase
      .from('users')
      .update({
        status: 'ACTIVO_FASE_1',
        baseline_locked: true,
        phase_started_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error completando onboarding del usuario: ${error.message}`);
    }
    return data as UserRecord;
  }

  async incrementLeadMessageCount(userId: string): Promise<number> {
    const { data: user, error: readError } = await this.supabase
      .from('users')
      .select('lead_message_count')
      .eq('id', userId)
      .single();

    if (readError) {
      throw new Error(`Error leyendo lead_message_count: ${readError.message}`);
    }

    const nextCount = Number(user.lead_message_count ?? 0) + 1;
    const { error: updateError } = await this.supabase
      .from('users')
      .update({ lead_message_count: nextCount })
      .eq('id', userId);

    if (updateError) {
      throw new Error(`Error incrementando lead_message_count: ${updateError.message}`);
    }
    return nextCount;
  }

  async consumeMonthlyQuota(userId: string, monthlyLimit: number): Promise<QuotaCheckResult> {
    const { data, error } = await this.supabase.rpc('consume_user_message_quota', {
      p_user_id: userId,
      p_monthly_limit: monthlyLimit,
    });

    if (error) {
      throw new Error(`Error consumiendo cuota mensual: ${error.message}`);
    }

    const row = Array.isArray(data) ? data[0] : data;
    return {
      allowed: Boolean(row?.allowed),
      currentCount: Number(row?.current_count ?? 0),
      quotaResetAt: String(row?.quota_reset_at ?? new Date().toISOString()),
    };
  }
}
