import type { AppSupabaseClient } from '../supabaseClient.js';
import type { AgentAuditLogInput, ConversationMessageRecord, MediaType } from '../types.js';

export interface ConversationRepository {
  getRecentMessages(userId: string, limit: number): Promise<ConversationMessageRecord[]>;
  saveMessage(input: {
    userId: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    mediaType?: MediaType;
    waMessageId?: string | null;
  }): Promise<ConversationMessageRecord>;
  hasProcessedWaMessageId(waMessageId: string): Promise<boolean>;
  logAgentAudit(input: AgentAuditLogInput): Promise<void>;
}

export class SupabaseConversationRepository implements ConversationRepository {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async getRecentMessages(userId: string, limit: number): Promise<ConversationMessageRecord[]> {
    const { data, error } = await this.supabase
      .from('conversation_messages')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw new Error(`Error leyendo historial de conversación: ${error.message}`);
    }

    return ((data ?? []) as ConversationMessageRecord[]).reverse();
  }

  async saveMessage(input: {
    userId: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    mediaType?: MediaType;
    waMessageId?: string | null;
  }): Promise<ConversationMessageRecord> {
    const { data, error } = await this.supabase
      .from('conversation_messages')
      .insert({
        user_id: input.userId,
        role: input.role,
        content: input.content,
        media_type: input.mediaType ?? 'text',
        wa_message_id: input.waMessageId ?? null,
      })
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error guardando mensaje conversacional: ${error.message}`);
    }
    return data as ConversationMessageRecord;
  }

  async hasProcessedWaMessageId(waMessageId: string): Promise<boolean> {
    const { data, error } = await this.supabase
      .from('conversation_messages')
      .select('id')
      .eq('wa_message_id', waMessageId)
      .maybeSingle();

    if (error) {
      throw new Error(`Error verificando idempotencia wa_message_id: ${error.message}`);
    }
    return Boolean(data);
  }

  async logAgentAudit(input: AgentAuditLogInput): Promise<void> {
    const { error } = await this.supabase.from('agent_audit_logs').insert({
      user_id: input.user_id,
      conversation_message_id: input.conversation_message_id ?? null,
      loaded_primary_skills: input.loaded_primary_skills,
      loaded_secondary_skills: input.loaded_secondary_skills,
      router_urgency: input.router_urgency,
      guardrails_triggered: input.guardrails_triggered,
      prompt_tokens: input.prompt_tokens,
      cached_prompt_tokens: input.cached_prompt_tokens,
      completion_tokens: input.completion_tokens,
      latency_ms: input.latency_ms,
      white_label_sanitized: input.white_label_sanitized,
    });

    if (error) {
      throw new Error(`Error guardando agent_audit_logs: ${error.message}`);
    }
  }
}
