import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { UserRecord } from '../src/db/types.js';
import type { SupportChatStore, SupportMessageRecord } from '../src/support/supportChatStore.js';
import { registerAdminRoutes, type AdminStore } from '../src/web/adminRoutes.js';
import { ADMIN_SESSION_COOKIE, hashPassword, signSessionToken } from '../src/web/sessionAuth.js';

function makeUser(id: string, fullName: string, phone: string): UserRecord {
  const now = new Date().toISOString();
  return {
    id,
    phone_number: phone,
    full_name: fullName,
    email: 'julissa@example.com',
    password_hash: hashPassword('Clave123'),
    status: 'ACTIVO_FASE_1',
    traffic_light: 'AMARILLO',
    phase_started_at: now,
    next_evaluation_at: null,
    baseline_locked: true,
    lead_message_count: 0,
    plan_type: 'PLAN_BASICO',
    subscription_status: 'ACTIVE',
    subscription_expires_at: null,
    monthly_message_count: 14,
    quota_reset_at: now,
    created_at: now,
    updated_at: now,
  };
}

describe('Admin Etapa 1: Resumen de seguimiento y sugerencias con IA', () => {
  it('expone conversationSummary en /api/admin/users y /api/admin/support/threads/:userId, y genera borradores IA en PROACTIVE y SUPPORT', async () => {
    const app = Fastify();
    const sessionSecret = 'test-admin-ai-suggestions-secret-32-chars!!';
    const user = makeUser('u-julissa', 'Julissa Espinoza', '51913949727');
    const summaryText =
      'Quedó en desayunar huevos en manteca de cerdo con palta y probar caldo de huesos antes de las 7 pm para mejorar su sueño.';
    const fourDaysAgo = new Date(Date.now() - 4 * 86_400_000).toISOString();

    const supportMessages: SupportMessageRecord[] = [
      {
        id: 'm-1',
        user_id: user.id,
        sender_role: 'USER',
        message: 'Hola, ¿puedo cambiar mi número de WhatsApp sin perder mi seguimiento?',
        read_by_admin: false,
        read_by_user: true,
        created_at: new Date().toISOString(),
      },
    ];

    const supportChatStore: SupportChatStore = {
      async listMessagesForUser() {
        return supportMessages;
      },
      async markAdminMessagesReadByUser() {},
      async sendUserMessage() {
        throw new Error('not used');
      },
      async countUnreadForUser() {
        return 0;
      },
      async countTotalUnreadForAdmin() {
        return 1;
      },
      async listThreadsForAdmin() {
        return [];
      },
      async getThreadMessagesForAdmin(uid) {
        return uid === user.id ? supportMessages : [];
      },
      async markUserMessagesReadByAdmin() {},
      async sendAdminReply() {
        throw new Error('not used');
      },
    };

    const adminStore: AdminStore = {
      async listUsersWithProfiles() {
        return [
          {
            user,
            country: 'Perú',
            regionPeru: 'Costa',
            age: 33,
            currentGoals: 'Dormir mejor',
            baselineConditions: ['sin_vesicula', 'estres_cronico_insomnio'],
            confirmedLabFlags: [],
            lastUserMessageAt: fourDaysAgo,
            conversationSummary: summaryText,
            aiIntakeSummary: 'Ficha inicial: 33 años, sin vesícula, objetivo dormir mejor.',
            cookingMode: 'OLLA_FAMILIAR',
          },
        ];
      },
      async getUserById(id) {
        return id === user.id ? user : null;
      },
      async updateUserFields() {
        return user;
      },
      async deleteUserById() {},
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
      async logAdminAction() {},
    };

    const generateReply = vi.fn(async (messages: Array<{ role: string; content: string }>) => {
      const userContent = messages.find((m) => m.role === 'user')?.content ?? '';
      if (userContent.includes('para {{2}}')) {
        return {
          content:
            '"Pasaron unos días desde que acordamos tus desayunos con palta y el caldo antes de las 7 pm.\n¿Cómo te sentiste con el sueño esta semana?"',
          usage: { promptTokens: 100, cachedPromptTokens: 0, completionTokens: 30, latencyMs: 120 },
        };
      }
      return {
        content:
          'Hola Julissa, sí puedes actualizar tu número desde la pestaña Panel en tu perfil sin perder tu historial ni tu plan de Fase 1.',
        usage: { promptTokens: 120, cachedPromptTokens: 0, completionTokens: 35, latencyMs: 130 },
      };
    });

    registerAdminRoutes(app, {
      webDir: process.cwd(),
      store: adminStore,
      whatsappProvider: {
        async sendTextMessage() {
          return { providerMessageId: 'wa-1' };
        },
      },
      supportChatStore,
      llmClient: { generateReply },
      adminPassword: 'secret',
      sessionSecret,
      isProduction: false,
      monthlyQuotaPlanBasico: 300,
      monthlyQuotaPlanFamiliar: 450,
      leadMaxMessages: 5,
    });

    const adminToken = signSessionToken(
      { role: 'admin', sub: 'admin', exp: Date.now() + 3600_000 },
      sessionSecret
    );
    const adminCookie = `${ADMIN_SESSION_COOKIE}=${adminToken}`;

    // 1. Sin sesión -> 401
    const unauthRes = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/suggest-message',
      payload: { mode: 'PROACTIVE', userId: user.id },
    });
    expect(unauthRes.statusCode).toBe(401);

    // 2. /api/admin/users expone conversationSummary y cookingMode
    const usersRes = await app.inject({
      method: 'GET',
      url: '/api/admin/users',
      headers: { cookie: adminCookie },
    });
    expect(usersRes.statusCode).toBe(200);
    const usersBody = usersRes.json();
    expect(usersBody.users[0].conversationSummary).toBe(summaryText);
    expect(usersBody.users[0].cookingMode).toBe('OLLA_FAMILIAR');

    // 3. /api/admin/support/threads/:userId devuelve context junto con messages
    const threadRes = await app.inject({
      method: 'GET',
      url: `/api/admin/support/threads/${user.id}`,
      headers: { cookie: adminCookie },
    });
    expect(threadRes.statusCode).toBe(200);
    const threadBody = threadRes.json();
    expect(threadBody.messages).toHaveLength(1);
    expect(threadBody.context.conversationSummary).toBe(summaryText);
    expect(threadBody.context.inactiveDays).toBeGreaterThanOrEqual(4);

    // 4. Sugerencia IA para PROACTIVE sanitiza saltos de línea y comillas para Meta {{2}}
    const proactiveRes = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/suggest-message',
      headers: { cookie: adminCookie },
      payload: { mode: 'PROACTIVE', userId: user.id },
    });
    expect(proactiveRes.statusCode).toBe(200);
    const proactiveBody = proactiveRes.json();
    expect(proactiveBody.source).toBe('AI');
    expect(proactiveBody.suggestion).not.toContain('\n');
    expect(proactiveBody.suggestion.startsWith('"')).toBe(false);
    expect(proactiveBody.suggestion).toContain('caldo antes de las 7 pm');

    // 5. Sugerencia IA para SUPPORT incluye historial del chat de soporte + resumen
    const supportRes = await app.inject({
      method: 'POST',
      url: '/api/admin/ai/suggest-message',
      headers: { cookie: adminCookie },
      payload: { mode: 'SUPPORT', userId: user.id },
    });
    expect(supportRes.statusCode).toBe(200);
    const supportBody = supportRes.json();
    expect(supportBody.source).toBe('AI');
    expect(supportBody.suggestion).toContain('actualizar tu número');
    const secondCallUserMsg = generateReply.mock.calls[1]?.[0]?.[1]?.content ?? '';
    expect(secondCallUserMsg).toContain(summaryText);
    expect(secondCallUserMsg).toContain('cambiar mi número de WhatsApp');

    await app.close();
  });
});
