import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { BiologicalProfileRecord, UserRecord } from '../src/db/types.js';
import type {
  AdminSupportThreadSummary,
  SupportChatStore,
  SupportMessageRecord,
} from '../src/support/supportChatStore.js';
import { registerAdminRoutes, type AdminStore } from '../src/web/adminRoutes.js';
import { registerPortalRoutes, type PortalStore } from '../src/web/portalRoutes.js';
import {
  ADMIN_SESSION_COOKIE,
  hashPassword,
  signSessionToken,
  USER_SESSION_COOKIE,
} from '../src/web/sessionAuth.js';

function makeUser(id: string, fullName: string, phone: string, email: string): UserRecord {
  const now = new Date().toISOString();
  return {
    id,
    phone_number: phone,
    full_name: fullName,
    email,
    password_hash: hashPassword('Clave123'),
    status: 'ACTIVO_FASE_1',
    traffic_light: 'VERDE',
    phase_started_at: now,
    next_evaluation_at: null,
    baseline_locked: true,
    lead_message_count: 0,
    plan_type: 'PLAN_BASICO',
    subscription_status: 'ACTIVE',
    subscription_expires_at: null,
    monthly_message_count: 2,
    quota_reset_at: now,
    created_at: now,
    updated_at: now,
  };
}

function createInMemorySupportStore(users: UserRecord[]): SupportChatStore {
  const rows: SupportMessageRecord[] = [];
  const userMap = new Map(users.map((u) => [u.id, u]));

  return {
    async listMessagesForUser(userId) {
      return rows.filter((r) => r.user_id === userId);
    },
    async markAdminMessagesReadByUser(userId) {
      for (const r of rows) {
        if (r.user_id === userId && r.sender_role === 'ADMIN') r.read_by_user = true;
      }
    },
    async sendUserMessage(userId, message) {
      const rec: SupportMessageRecord = {
        id: randomUUID(),
        user_id: userId,
        sender_role: 'USER',
        message: message.trim(),
        read_by_admin: false,
        read_by_user: true,
        created_at: new Date().toISOString(),
      };
      rows.push(rec);
      return rec;
    },
    async countUnreadForUser(userId) {
      return rows.filter((r) => r.user_id === userId && r.sender_role === 'ADMIN' && !r.read_by_user)
        .length;
    },
    async countTotalUnreadForAdmin() {
      return rows.filter((r) => r.sender_role === 'USER' && !r.read_by_admin).length;
    },
    async listThreadsForAdmin() {
      const grouped = new Map<string, SupportMessageRecord[]>();
      for (const r of rows) {
        const list = grouped.get(r.user_id) ?? [];
        list.push(r);
        grouped.set(r.user_id, list);
      }
      const out: AdminSupportThreadSummary[] = [];
      for (const [uid, list] of grouped.entries()) {
        const last = list[list.length - 1]!;
        const u = userMap.get(uid);
        out.push({
          userId: uid,
          fullName: u?.full_name ?? 'Usuario',
          phoneNumber: u?.phone_number ?? '',
          email: u?.email ?? null,
          userStatus: u?.status ?? 'LEAD',
          lastMessage: last.message,
          lastSenderRole: last.sender_role,
          lastMessageAt: last.created_at,
          unreadCount: list.filter((r) => r.sender_role === 'USER' && !r.read_by_admin).length,
          totalMessages: list.length,
        });
      }
      return out;
    },
    async getThreadMessagesForAdmin(userId) {
      return rows.filter((r) => r.user_id === userId);
    },
    async markUserMessagesReadByAdmin(userId) {
      for (const r of rows) {
        if (r.user_id === userId && r.sender_role === 'USER') r.read_by_admin = true;
      }
    },
    async sendAdminReply(userId, message) {
      for (const r of rows) {
        if (r.user_id === userId && r.sender_role === 'USER') r.read_by_admin = true;
      }
      const rec: SupportMessageRecord = {
        id: randomUUID(),
        user_id: userId,
        sender_role: 'ADMIN',
        message: message.trim(),
        read_by_admin: true,
        read_by_user: false,
        created_at: new Date().toISOString(),
      };
      rows.push(rec);
      return rec;
    },
  };
}

describe('Chat de Soporte integrado (/app <-> /admin)', () => {
  it('permite al usuario dejar consultas, al admin ver no leídos y responder, manteniendo aislamiento por cuenta', async () => {
    const app = Fastify();
    const sessionSecret = 'test-support-chat-secret-at-least-32-chars';
    const userA = makeUser('u-sup-a', 'Ana Quicaño', '51934533377', 'ana@example.com');
    const userB = makeUser('u-sup-b', 'Carlos Otro', '51999888777', 'carlos@example.com');
    const supportStore = createInMemorySupportStore([userA, userB]);

    const portalStore: PortalStore = {
      async findUserByEmail(email) {
        return [userA, userB].find((u) => u.email === email) ?? null;
      },
      async findUserById(id) {
        return [userA, userB].find((u) => u.id === id) ?? null;
      },
      async getProfileByUserId(): Promise<BiologicalProfileRecord | null> {
        return null;
      },
      async getConfirmedLabFlags() {
        return [];
      },
      async getUserStats() {
        return { totalTurns: 2, topSkills: [], lastInteractionAt: null };
      },
    };

    const adminStore: AdminStore = {
      async listUsersWithProfiles() {
        return [userA, userB].map((user) => ({
          user,
          regionPeru: 'Costa',
          age: 27,
          currentGoals: 'Bajar de peso',
          baselineConditions: [],
          confirmedLabFlags: [],
        }));
      },
      async getUserById(id) {
        return [userA, userB].find((u) => u.id === id) ?? null;
      },
      async updateUserFields(id, fields) {
        const base = [userA, userB].find((u) => u.id === id)!;
        return { ...base, ...fields };
      },
      async deleteUserById() {
        // noop
      },
      async getOverviewMetrics() {
        return {
          deepseek: {
            totalTurnsRecent: 0,
            promptTokens: 0,
            cachedPromptTokens: 0,
            cacheHitRatePct: 0,
            avgLatencyMs: 0,
            redFlagEvents: 0,
          },
          openEscalations: [],
          suggestedLabCategories: [],
        };
      },
      async logAdminAction() {
        // noop
      },
    };

    registerPortalRoutes(app, {
      webDir: process.cwd(),
      store: portalStore,
      supportChatStore: supportStore,
      sessionSecret,
      isProduction: false,
      whatsappBotNumber: '51954750523',
      supportWhatsappNumber: '51941523331',
      monthlyQuotaPlanBasico: 300,
      monthlyQuotaPlanFamiliar: 300,
      leadMaxMessages: 5,
    });

    registerAdminRoutes(app, {
      webDir: process.cwd(),
      store: adminStore,
      whatsappProvider: { async sendTextMessage() {} },
      supportChatStore: supportStore,
      adminPassword: 'admin-password-123',
      sessionSecret,
      isProduction: false,
      monthlyQuotaPlanBasico: 300,
      monthlyQuotaPlanFamiliar: 300,
      leadMaxMessages: 5,
    });

    const cookieA = `${USER_SESSION_COOKIE}=${encodeURIComponent(
      signSessionToken({ role: 'user', sub: userA.id, exp: Date.now() + 60_000 }, sessionSecret)
    )}`;
    const cookieB = `${USER_SESSION_COOKIE}=${encodeURIComponent(
      signSessionToken({ role: 'user', sub: userB.id, exp: Date.now() + 60_000 }, sessionSecret)
    )}`;
    const cookieAdmin = `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(
      signSessionToken({ role: 'admin', sub: 'admin', exp: Date.now() + 60_000 }, sessionSecret)
    )}`;

    // 1. Usuario A envía una consulta de soporte desde su perfil /app
    const sendRes = await app.inject({
      method: 'POST',
      url: '/api/portal/support/messages',
      headers: { cookie: cookieA },
      payload: { message: 'Hola soporte, quiero cambiar al Plan Familiar el próximo mes.' },
    });
    expect(sendRes.statusCode).toBe(201);

    // 2. Usuario B NO puede ver los mensajes de Usuario A
    const bMsgs = await app.inject({
      method: 'GET',
      url: '/api/portal/support/messages',
      headers: { cookie: cookieB },
    });
    expect(bMsgs.statusCode).toBe(200);
    expect(bMsgs.json().messages).toHaveLength(0);

    // 3. Admin ve 1 conversación con 1 mensaje sin leer en /api/admin/overview y /threads
    const overview = await app.inject({
      method: 'GET',
      url: '/api/admin/overview',
      headers: { cookie: cookieAdmin },
    });
    expect(overview.json().counts.supportUnreadTotal).toBe(1);

    const threads = await app.inject({
      method: 'GET',
      url: '/api/admin/support/threads',
      headers: { cookie: cookieAdmin },
    });
    expect(threads.statusCode).toBe(200);
    expect(threads.json().threads).toHaveLength(1);
    expect(threads.json().threads[0].userId).toBe(userA.id);
    expect(threads.json().threads[0].unreadCount).toBe(1);

    // 4. Admin responde al hilo de Usuario A
    const replyRes = await app.inject({
      method: 'POST',
      url: `/api/admin/support/threads/${userA.id}/reply`,
      headers: { cookie: cookieAdmin },
      payload: { message: '¡Hola Ana! Claro, apenas quieras hacerlo te guiamos desde Pagos.' },
    });
    expect(replyRes.statusCode).toBe(201);

    // 5. Usuario A ve supportUnreadCount = 1 en /api/portal/me, y al abrir el chat lee la respuesta y queda en 0
    const meBefore = await app.inject({
      method: 'GET',
      url: '/api/portal/me',
      headers: { cookie: cookieA },
    });
    expect(meBefore.json().supportUnreadCount).toBe(1);

    const aMsgs = await app.inject({
      method: 'GET',
      url: '/api/portal/support/messages',
      headers: { cookie: cookieA },
    });
    expect(aMsgs.statusCode).toBe(200);
    expect(aMsgs.json().messages).toHaveLength(2);
    expect(aMsgs.json().messages[1].sender_role).toBe('ADMIN');

    const meAfter = await app.inject({
      method: 'GET',
      url: '/api/portal/me',
      headers: { cookie: cookieA },
    });
    expect(meAfter.json().supportUnreadCount).toBe(0);

    await app.close();
  });
});
