import type { AppSupabaseClient } from '../db/supabaseClient.js';

export type SupportSenderRole = 'USER' | 'ADMIN';

export interface SupportMessageRecord {
  id: string;
  user_id: string;
  sender_role: SupportSenderRole;
  message: string;
  read_by_admin: boolean;
  read_by_user: boolean;
  created_at: string;
}

export interface AdminSupportThreadSummary {
  userId: string;
  fullName: string;
  phoneNumber: string;
  email: string | null;
  userStatus: string;
  lastMessage: string;
  lastSenderRole: SupportSenderRole;
  lastMessageAt: string;
  unreadCount: number;
  totalMessages: number;
}

export interface SupportChatStore {
  listMessagesForUser(userId: string): Promise<SupportMessageRecord[]>;
  markAdminMessagesReadByUser(userId: string): Promise<void>;
  sendUserMessage(userId: string, message: string): Promise<SupportMessageRecord>;
  countUnreadForUser(userId: string): Promise<number>;
  countTotalUnreadForAdmin(): Promise<number>;
  listThreadsForAdmin(): Promise<AdminSupportThreadSummary[]>;
  getThreadMessagesForAdmin(userId: string): Promise<SupportMessageRecord[]>;
  markUserMessagesReadByAdmin(userId: string): Promise<void>;
  sendAdminReply(userId: string, message: string): Promise<SupportMessageRecord>;
}

export class SupabaseSupportChatStore implements SupportChatStore {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async listMessagesForUser(userId: string): Promise<SupportMessageRecord[]> {
    const { data, error } = await this.supabase
      .from('support_messages')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .limit(150);

    if (error) {
      throw new Error(`Error leyendo mensajes de soporte: ${error.message}`);
    }
    return (data ?? []) as SupportMessageRecord[];
  }

  async markAdminMessagesReadByUser(userId: string): Promise<void> {
    const { error } = await this.supabase
      .from('support_messages')
      .update({ read_by_user: true })
      .eq('user_id', userId)
      .eq('sender_role', 'ADMIN')
      .eq('read_by_user', false);

    if (error) {
      throw new Error(`Error marcando respuestas de soporte como leídas: ${error.message}`);
    }
  }

  async sendUserMessage(userId: string, message: string): Promise<SupportMessageRecord> {
    const { data, error } = await this.supabase
      .from('support_messages')
      .insert({
        user_id: userId,
        sender_role: 'USER',
        message: message.trim(),
        read_by_user: true,
        read_by_admin: false,
      })
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error enviando mensaje de soporte: ${error.message}`);
    }
    return data as SupportMessageRecord;
  }

  async countUnreadForUser(userId: string): Promise<number> {
    const { count, error } = await this.supabase
      .from('support_messages')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('sender_role', 'ADMIN')
      .eq('read_by_user', false);

    if (error) return 0;
    return count ?? 0;
  }

  async countTotalUnreadForAdmin(): Promise<number> {
    const { count, error } = await this.supabase
      .from('support_messages')
      .select('id', { count: 'exact', head: true })
      .eq('sender_role', 'USER')
      .eq('read_by_admin', false);

    if (error) return 0;
    return count ?? 0;
  }

  async listThreadsForAdmin(): Promise<AdminSupportThreadSummary[]> {
    const { data: messages, error } = await this.supabase
      .from('support_messages')
      .select('user_id, sender_role, message, read_by_admin, created_at')
      .order('created_at', { ascending: false })
      .limit(1000);

    if (error) {
      throw new Error(`Error listando conversaciones de soporte: ${error.message}`);
    }

    const threadMap = new Map<
      string,
      {
        lastMessage: string;
        lastSenderRole: SupportSenderRole;
        lastMessageAt: string;
        unreadCount: number;
        totalMessages: number;
      }
    >();

    for (const row of messages ?? []) {
      const uid = String(row.user_id);
      const existing = threadMap.get(uid);
      const isUnread = row.sender_role === 'USER' && row.read_by_admin === false;
      if (!existing) {
        threadMap.set(uid, {
          lastMessage: String(row.message),
          lastSenderRole: row.sender_role as SupportSenderRole,
          lastMessageAt: String(row.created_at),
          unreadCount: isUnread ? 1 : 0,
          totalMessages: 1,
        });
      } else {
        existing.totalMessages += 1;
        if (isUnread) existing.unreadCount += 1;
      }
    }

    const userIds = Array.from(threadMap.keys());
    if (userIds.length === 0) return [];

    const { data: usersData, error: usersErr } = await this.supabase
      .from('users')
      .select('id, full_name, phone_number, email, status')
      .in('id', userIds);

    if (usersErr) {
      throw new Error(`Error cargando datos de usuarios para soporte: ${usersErr.message}`);
    }

    const userMap = new Map<
      string,
      { full_name: string | null; phone_number: string; email: string | null; status: string }
    >();
    for (const u of usersData ?? []) {
      userMap.set(String(u.id), {
        full_name: (u.full_name as string | null) ?? null,
        phone_number: String(u.phone_number),
        email: (u.email as string | null) ?? null,
        status: String(u.status),
      });
    }

    const list: AdminSupportThreadSummary[] = userIds.map((uid) => {
      const t = threadMap.get(uid)!;
      const u = userMap.get(uid);
      return {
        userId: uid,
        fullName: u?.full_name ?? 'Usuario BioVolt',
        phoneNumber: u?.phone_number ?? '',
        email: u?.email ?? null,
        userStatus: u?.status ?? 'LEAD',
        lastMessage: t.lastMessage,
        lastSenderRole: t.lastSenderRole,
        lastMessageAt: t.lastMessageAt,
        unreadCount: t.unreadCount,
        totalMessages: t.totalMessages,
      };
    });

    // Primero los hilos con mensajes sin leer, luego por fecha más reciente
    list.sort((a, b) => {
      if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
      if (b.unreadCount > 0 && a.unreadCount === 0) return 1;
      return b.lastMessageAt.localeCompare(a.lastMessageAt);
    });

    return list;
  }

  async getThreadMessagesForAdmin(userId: string): Promise<SupportMessageRecord[]> {
    return this.listMessagesForUser(userId);
  }

  async markUserMessagesReadByAdmin(userId: string): Promise<void> {
    const { error } = await this.supabase
      .from('support_messages')
      .update({ read_by_admin: true })
      .eq('user_id', userId)
      .eq('sender_role', 'USER')
      .eq('read_by_admin', false);

    if (error) {
      throw new Error(`Error marcando mensajes de usuario como leídos: ${error.message}`);
    }
  }

  async sendAdminReply(userId: string, message: string): Promise<SupportMessageRecord> {
    await this.markUserMessagesReadByAdmin(userId);
    const { data, error } = await this.supabase
      .from('support_messages')
      .insert({
        user_id: userId,
        sender_role: 'ADMIN',
        message: message.trim(),
        read_by_admin: true,
        read_by_user: false,
      })
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error enviando respuesta de soporte: ${error.message}`);
    }
    return data as SupportMessageRecord;
  }
}
