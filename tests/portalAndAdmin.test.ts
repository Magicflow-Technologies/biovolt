import path from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { BiologicalProfileRecord, UserRecord } from '../src/db/types.js';
import {
  registerAdminRoutes,
  type AdminStore,
  type AdminUserRow,
} from '../src/web/adminRoutes.js';
import { registerPortalRoutes, type PortalStore } from '../src/web/portalRoutes.js';
import {
  ADMIN_SESSION_COOKIE,
  signSessionToken,
  USER_SESSION_COOKIE,
  verifySessionToken,
} from '../src/web/sessionAuth.js';

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  const now = new Date().toISOString();
  return {
    id: 'u-portal-1',
    phone_number: '51941523331',
    full_name: 'Maycol',
    status: 'ACTIVO_FASE_1',
    traffic_light: 'AMARILLO',
    phase_started_at: now,
    next_evaluation_at: new Date(Date.now() + 90 * 86_400_000).toISOString(),
    baseline_locked: true,
    lead_message_count: 0,
    plan_type: 'PLAN_BASICO',
    subscription_status: 'ACTIVE',
    subscription_expires_at: new Date(Date.now() + 25 * 86_400_000).toISOString(),
    monthly_message_count: 260,
    quota_reset_at: new Date(Date.now() + 10 * 86_400_000).toISOString(),
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeProfile(overrides: Partial<BiologicalProfileRecord> = {}): BiologicalProfileRecord {
  const now = new Date().toISOString();
  return {
    id: 'p-portal-1',
    user_id: 'u-portal-1',
    age: 34,
    sex: 'M',
    region_peru: 'Costa',
    baseline_conditions: ['hipertension', 'gastritis'],
    medications: [],
    dietary_preferences: {},
    current_goals: 'Recuperar energía estable',
    pending_profile_confirmations: [],
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe('Portal de Usuario (/app) + Panel de Administración (/admin)', () => {
  const secret = 'test-hmac-secret-at-least-32-chars-long';

  it('firma y valida tokens de sesión HMAC y rechaza tokens alterados o expirados', () => {
    const valid = signSessionToken(
      { role: 'admin', sub: 'admin', exp: Date.now() + 60_000 },
      secret
    );
    expect(verifySessionToken(valid, secret, 'admin')?.sub).toBe('admin');
    expect(verifySessionToken(valid, secret, 'user')).toBeNull();
    expect(verifySessionToken(`${valid}tampered`, secret, 'admin')).toBeNull();

    const expired = signSessionToken(
      { role: 'user', sub: 'u1', exp: Date.now() - 1000 },
      secret
    );
    expect(verifySessionToken(expired, secret, 'user')).toBeNull();
  });

  it('flujo OTP WhatsApp en /app y datos curiosos respetan bloqueo de sodio en hipertensión', async () => {
    const app = Fastify();
    const user = makeUser();
    const profile = makeProfile();
    const sentMessages: Array<{ to: string; text: string }> = [];
    let storedOtpHash = '';

    const portalStore: PortalStore = {
      async findUserByPhone(phone) {
        return phone === user.phone_number ? user : null;
      },
      async findUserById(id) {
        return id === user.id ? user : null;
      },
      async getProfileByUserId() {
        return profile;
      },
      async getConfirmedLabFlags() {
        return ['FLAG_BP_HIGH'];
      },
      async getUserStats() {
        return {
          totalTurns: 14,
          topSkills: [{ skill: '03-alimentacion-alta-densidad', count: 8 }],
          lastInteractionAt: new Date().toISOString(),
        };
      },
      async saveOtpCode(input) {
        storedOtpHash = input.codeHash;
      },
      async verifyAndConsumeOtp(_phone, hash) {
        if (hash === storedOtpHash) {
          return { ok: true, userId: user.id };
        }
        return { ok: false, reason: 'Código incorrecto' };
      },
    };

    registerPortalRoutes(app, {
      webDir: path.resolve(process.cwd(), 'web'),
      store: portalStore,
      whatsappProvider: {
        async sendTextMessage(to, text) {
          sentMessages.push({ to, text });
        },
      },
      sessionSecret: secret,
      isProduction: false,
      whatsappBotNumber: '51954750523',
      monthlyQuotaPlanBasico: 300,
      monthlyQuotaPlanFamiliar: 300,
      leadMaxMessages: 5,
    });

    // 1. Solicitar OTP
    const reqRes = await app.inject({
      method: 'POST',
      url: '/api/portal/request-otp',
      payload: { phoneNumber: '941 523 331' },
    });
    expect(reqRes.statusCode).toBe(200);
    expect(sentMessages).toHaveLength(1);
    const codeMatch = sentMessages[0]!.text.match(/\*(\d{6})\*/);
    expect(codeMatch).not.toBeNull();
    const otpCode = codeMatch![1]!;

    // 2. Verificar OTP y recibir cookie de sesión
    const verRes = await app.inject({
      method: 'POST',
      url: '/api/portal/verify-otp',
      payload: { phoneNumber: '941523331', code: otpCode },
    });
    expect(verRes.statusCode).toBe(200);
    const setCookie = String(verRes.headers['set-cookie']);
    expect(setCookie).toContain(`${USER_SESSION_COOKIE}=`);

    // 3. Consultar /api/portal/me con cookie válida
    const meRes = await app.inject({
      method: 'GET',
      url: '/api/portal/me',
      headers: { cookie: setCookie.split(';')[0] },
    });
    expect(meRes.statusCode).toBe(200);
    const meBody = meRes.json();
    expect(meBody.user.trafficLight).toBe('ROJO'); // forzado por hipertensión + FLAG_BP_HIGH
    expect(meBody.usage.used).toBe(260);
    expect(meBody.usage.limit).toBe(300);
    expect(meBody.curiousFacts.length).toBeGreaterThanOrEqual(3);
    // Verifica que las cápsulas respetan el bloqueo de sodio
    const hasSafeSodiumFact = meBody.curiousFacts.some(
      (f: { id: string }) => f.id === 'hydration-safe-sodium'
    );
    expect(hasSafeSodiumFact).toBe(true);

    await app.close();
  });

  it('panel /admin protege rutas sin sesión, detecta exceso de cuota y permite dar de alta / bloquear', async () => {
    const app = Fastify();
    let leadUser = makeUser({
      id: 'u-lead-1',
      phone_number: '51988888888',
      full_name: 'Ana Lead',
      status: 'LEAD',
      traffic_light: 'VERDE',
      plan_type: 'LEAD_FREE',
      subscription_status: 'NONE',
      lead_message_count: 5,
      monthly_message_count: 0,
    });
    const overQuotaUser = makeUser({
      id: 'u-over-1',
      phone_number: '51977777777',
      full_name: 'Pedro Excedido',
      status: 'ACTIVO_FASE_1',
      monthly_message_count: 300,
    });

    const auditActions: string[] = [];
    const sentWa: string[] = [];
    const deletedIds: string[] = [];

    const adminStore: AdminStore = {
      async listUsersWithProfiles(): Promise<AdminUserRow[]> {
        return [
          {
            user: leadUser,
            regionPeru: 'Sierra',
            age: 29,
            currentGoals: 'Desinflamar',
            baselineConditions: [],
            confirmedLabFlags: [],
          },
          {
            user: overQuotaUser,
            regionPeru: 'Costa',
            age: 44,
            currentGoals: 'Energía',
            baselineConditions: ['gastritis'],
            confirmedLabFlags: [],
          },
        ].filter((row) => !deletedIds.includes(row.user.id));
      },
      async getUserById(id) {
        if (deletedIds.includes(id)) return null;
        if (id === leadUser.id) return leadUser;
        if (id === overQuotaUser.id) return overQuotaUser;
        return null;
      },
      async updateUserFields(id, fields) {
        if (id === leadUser.id) {
          leadUser = { ...leadUser, ...fields };
          return leadUser;
        }
        return { ...overQuotaUser, ...fields };
      },
      async deleteUserById(id) {
        deletedIds.push(id);
      },
      async getOverviewMetrics() {
        return {
          deepseek: {
            totalTurnsRecent: 10,
            promptTokens: 20000,
            cachedPromptTokens: 15000,
            cacheHitRatePct: 75,
            avgLatencyMs: 950,
            redFlagEvents: 1,
          },
          openEscalations: [],
          suggestedLabCategories: [],
        };
      },
      async logAdminAction(_uid, action) {
        auditActions.push(action);
      },
    };

    registerAdminRoutes(app, {
      webDir: path.resolve(process.cwd(), 'web'),
      store: adminStore,
      whatsappProvider: {
        async sendTextMessage(to) {
          sentWa.push(to);
        },
      },
      adminPassword: 'super-secret-admin-password',
      sessionSecret: secret,
      isProduction: false,
      monthlyQuotaPlanBasico: 300,
      monthlyQuotaPlanFamiliar: 300,
      leadMaxMessages: 5,
    });

    // 1. Bloqueado sin cookie de admin
    const unauth = await app.inject({ method: 'GET', url: '/api/admin/overview' });
    expect(unauth.statusCode).toBe(401);

    // 2. Login admin
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/admin/login',
      payload: { password: 'super-secret-admin-password' },
    });
    expect(loginRes.statusCode).toBe(200);
    const adminCookie = String(loginRes.headers['set-cookie']).split(';')[0]!;
    expect(adminCookie).toContain(`${ADMIN_SESSION_COOKIE}=`);

    // 3. Overview muestra usuarios excedidos y Cache Hit de DeepSeek
    const overviewRes = await app.inject({
      method: 'GET',
      url: '/api/admin/overview',
      headers: { cookie: adminCookie },
    });
    expect(overviewRes.statusCode).toBe(200);
    const overview = overviewRes.json();
    expect(overview.counts.totalUsers).toBe(2);
    expect(overview.counts.nearOrOverQuota).toBe(2);
    expect(overview.deepseek.cacheHitRatePct).toBe(75);

    // 4. Dar de alta al LEAD por 30 días y notificar por WhatsApp
    const activateRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${leadUser.id}`,
      headers: { cookie: adminCookie },
      payload: {
        action: 'ACTIVATE_PLAN',
        planType: 'PLAN_BASICO',
        initialStatus: 'ONBOARDING',
        days: 30,
        notifyWhatsApp: true,
      },
    });
    expect(activateRes.statusCode).toBe(200);
    expect(leadUser.status).toBe('ONBOARDING');
    expect(leadUser.subscription_status).toBe('ACTIVE');
    expect(sentWa).toEqual(['51988888888']);
    expect(auditActions).toContain('ACTIVATE_PLAN');

    // 5. Bloquear en ROJO
    const blockRes = await app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${leadUser.id}`,
      headers: { cookie: adminCookie },
      payload: { action: 'BLOCK_RED' },
    });
    expect(blockRes.statusCode).toBe(200);
    expect(leadUser.status).toBe('BLOQUEADO_ROJO');
    expect(leadUser.traffic_light).toBe('ROJO');

    // 6. Eliminar permanentemente de la BD
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/admin/users/${leadUser.id}`,
      headers: { cookie: adminCookie },
    });
    expect(delRes.statusCode).toBe(200);
    expect(deletedIds).toContain(leadUser.id);
    expect(auditActions).toContain('DELETE_USER');

    await app.close();
  });
});
