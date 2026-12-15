import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { BiologicalProfileRecord, UserRecord } from '../src/db/types.js';
import {
  FamilyPlanService,
  type FamilyGroupMemberRecord,
  type FamilyGroupRecord,
  type FamilyPlanStore,
} from '../src/family/familyPlanService.js';
import { registerPortalRoutes, type PortalStore } from '../src/web/portalRoutes.js';
import {
  hashPassword,
  signSessionToken,
  USER_SESSION_COOKIE,
} from '../src/web/sessionAuth.js';

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    phone_number: '51941523331',
    full_name: 'Maycol Titular',
    email: 'titular@biovolt.pe',
    password_hash: hashPassword('ClaveSegura123'),
    status: 'ACTIVO_FASE_1',
    traffic_light: 'VERDE',
    phase_started_at: now,
    next_evaluation_at: null,
    baseline_locked: true,
    lead_message_count: 0,
    plan_type: 'PLAN_FAMILIAR',
    subscription_status: 'ACTIVE',
    subscription_expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    monthly_message_count: 10,
    quota_reset_at: now,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function createInMemoryFamilyStore(initialUsers: UserRecord[]) {
  const users = new Map<string, UserRecord>();
  for (const u of initialUsers) users.set(u.id, { ...u });
  const groups = new Map<string, FamilyGroupRecord>();
  const members = new Map<string, FamilyGroupMemberRecord>();

  const store: FamilyPlanStore = {
    async getGroupById(groupId) {
      return groups.get(groupId) ?? null;
    },
    async getGroupByOwnerId(ownerUserId) {
      for (const g of groups.values()) {
        if (g.owner_user_id === ownerUserId) return g;
      }
      return null;
    },
    async getActiveMembershipByUserId(userId) {
      for (const m of members.values()) {
        if (m.user_id === userId && m.status === 'ACTIVE') {
          const g = groups.get(m.group_id);
          if (g) return { group: g, member: m };
        }
      }
      return null;
    },
    async listMembersByGroupId(groupId) {
      return Array.from(members.values())
        .filter((m) => m.group_id === groupId)
        .sort((a, b) => a.seat_number - b.seat_number || b.updated_at.localeCompare(a.updated_at));
    },
    async listAllGroupsWithMembers() {
      return Array.from(groups.values()).map((group) => ({
        group,
        members: Array.from(members.values())
          .filter((m) => m.group_id === group.id && (m.status === 'ACTIVE' || m.status === 'INVITED'))
          .map((m) => ({
            ...m,
            user: m.user_id ? (users.get(m.user_id) ?? null) : null,
          })),
      }));
    },
    async createGroup(input) {
      const now = new Date().toISOString();
      const rec: FamilyGroupRecord = {
        id: randomUUID(),
        owner_user_id: input.ownerUserId,
        max_seats: input.maxSeats,
        subscription_status: input.subscriptionStatus,
        subscription_expires_at: input.subscriptionExpiresAt,
        created_at: now,
        updated_at: now,
      };
      groups.set(rec.id, rec);
      return rec;
    },
    async updateGroup(groupId, patch) {
      const existing = groups.get(groupId)!;
      const updated = { ...existing, ...patch, updated_at: new Date().toISOString() };
      groups.set(groupId, updated);
      return updated;
    },
    async createMember(input) {
      const now = new Date().toISOString();
      const rec: FamilyGroupMemberRecord = {
        id: randomUUID(),
        ...input,
        created_at: now,
        updated_at: now,
      };
      members.set(rec.id, rec);
      return rec;
    },
    async updateMember(memberId, patch) {
      const existing = members.get(memberId)!;
      const updated = { ...existing, ...patch, updated_at: new Date().toISOString() };
      members.set(memberId, updated);
      return updated;
    },
    async findInvitedMemberByToken(inviteToken) {
      for (const m of members.values()) {
        if (m.invite_token === inviteToken && m.status === 'INVITED') {
          const g = groups.get(m.group_id);
          if (g) return { group: g, member: m };
        }
      }
      return null;
    },
    async findUserById(userId) {
      return users.get(userId) ?? null;
    },
    async findUserByPhone(phoneNumber) {
      for (const u of users.values()) {
        if (u.phone_number === phoneNumber) return u;
      }
      return null;
    },
    async updateUserSubscriptionFields(userId, fields) {
      const existing = users.get(userId)!;
      const updated = { ...existing, ...fields, updated_at: new Date().toISOString() };
      users.set(userId, updated);
      return updated;
    },
  };

  return { store, users, groups, members };
}

describe('Plan Familiar (3 cupos privados, anti-abuso, traspaso de titular) y cambio de número', () => {
  it('gestiona cupos privados, hereda cuota al reemplazar, aplica límite de 30 días y permite transferir titularidad desde Admin', async () => {
    const owner = makeUser({ id: 'u-owner', phone_number: '51941523331', full_name: 'Maycol' });
    const memberA = makeUser({
      id: 'u-mem-a',
      phone_number: '51942900456',
      full_name: 'Vánedy',
      status: 'LEAD',
      plan_type: 'LEAD_FREE',
      subscription_status: 'NONE',
      monthly_message_count: 0,
    });
    const memberB = makeUser({
      id: 'u-mem-b',
      phone_number: '51913949727',
      full_name: 'Julissa',
      status: 'LEAD',
      plan_type: 'LEAD_FREE',
      subscription_status: 'NONE',
      monthly_message_count: 0,
    });
    const memberC = makeUser({
      id: 'u-mem-c',
      phone_number: '51988776655',
      full_name: 'Carlos',
      status: 'LEAD',
      plan_type: 'LEAD_FREE',
      subscription_status: 'NONE',
      monthly_message_count: 0,
    });

    const mem = createInMemoryFamilyStore([owner, memberA, memberB, memberC]);
    const service = new FamilyPlanService(mem.store);

    // 1. Titular activa Plan Familiar (30 días)
    const { group } = await service.activateOrRenewFamilyGroupForOwner({
      ownerUserId: owner.id,
      durationDays: 30,
    });

    // 2. Titular asigna Cupo 2 a Vánedy (ya existente -> se activa al instante)
    const assign2 = await service.assignOrReplaceSeat({
      ownerUserId: owner.id,
      seatNumber: 2,
      memberName: 'Vánedy',
      memberPhone: '942900456',
      appPublicUrl: 'https://biovolt.dashbportal.com',
    });
    expect(assign2.mode).toBe('ACTIVATED_EXISTING');
    expect(mem.users.get(memberA.id)?.subscription_status).toBe('ACTIVE');

    // Simular que Vánedy consumió 180 mensajes este mes
    mem.users.get(memberA.id)!.monthly_message_count = 180;

    // 3. Titular asigna Cupo 3 a un número nuevo (crea invitación privada)
    const assign3 = await service.assignOrReplaceSeat({
      ownerUserId: owner.id,
      seatNumber: 3,
      memberName: 'Hermano Nuevo',
      memberPhone: '999111222',
      appPublicUrl: 'https://biovolt.dashbportal.com',
    });
    expect(assign3.mode).toBe('INVITED_NEW');
    expect(assign3.inviteUrl).toContain('/registro?invite=');

    // 4. Titular reemplaza Cupo 2 (sale Vánedy -> PAUSADO con su historial intacto; entra Julissa heredando los 180 mensajes)
    const replace2 = await service.assignOrReplaceSeat({
      ownerUserId: owner.id,
      seatNumber: 2,
      memberName: 'Julissa',
      memberPhone: '913949727',
      appPublicUrl: 'https://biovolt.dashbportal.com',
    });
    expect(replace2.mode).toBe('ACTIVATED_EXISTING');
    expect(replace2.carriedQuota).toBe(180);
    expect(mem.users.get(memberA.id)?.status).toBe('PAUSADO');
    expect(mem.users.get(memberB.id)?.monthly_message_count).toBe(180);

    // 5. Anti-abuso: intentar volver a cambiar Cupo 2 antes de 30 días debe fallar
    await expect(
      service.assignOrReplaceSeat({
        ownerUserId: owner.id,
        seatNumber: 2,
        memberName: 'Carlos',
        memberPhone: '988776655',
        appPublicUrl: 'https://biovolt.dashbportal.com',
      })
    ).rejects.toThrow(/30 día|recientemente/i);

    // 6. Transferencia de titularidad desde Admin (caso pérdida/accidente del titular original)
    const transfer = await service.transferGroupOwnership({
      groupId: group.id,
      newOwnerUserId: memberB.id,
      removePreviousOwner: true,
    });
    expect(transfer.newOwnerUserId).toBe(memberB.id);
    expect(mem.groups.get(group.id)?.owner_user_id).toBe(memberB.id);
    expect(mem.users.get(owner.id)?.status).toBe('PAUSADO');

    // Nuevo titular ve su panel de gestión de cupos (sin datos médicos de nadie)
    const newOwnerSummary = await service.getUserFamilySummary(
      memberB.id,
      'https://biovolt.dashbportal.com'
    );
    expect(newOwnerSummary.role).toBe('OWNER');
    expect(newOwnerSummary.hasFamilyGroup).toBe(true);
  });

  it('permite cambiar el número de WhatsApp propio desde /app validando contraseña y manteniendo el mismo user_id/historial', async () => {
    const app = Fastify();
    const sessionSecret = 'test-family-phone-secret-at-least-32-chars';
    const user1 = makeUser({
      id: 'u-phone-1',
      phone_number: '51941523331',
      email: 'maycol@biovolt.pe',
      password_hash: hashPassword('MiClave2026'),
    });
    const user2 = makeUser({
      id: 'u-phone-2',
      phone_number: '51942900456',
      email: 'otro@biovolt.pe',
    });

    const users = new Map<string, UserRecord>([
      [user1.id, user1],
      [user2.id, user2],
    ]);

    const mockPortalStore: PortalStore = {
      async findUserByEmail(email) {
        for (const u of users.values()) if (u.email === email) return u;
        return null;
      },
      async findUserById(id) {
        return users.get(id) ?? null;
      },
      async findUserByPhone(phone) {
        for (const u of users.values()) if (u.phone_number === phone) return u;
        return null;
      },
      async updateUserPhoneNumber(id, newPhone) {
        const u = users.get(id)!;
        const updated = { ...u, phone_number: newPhone };
        users.set(id, updated);
        return updated;
      },
      async getProfileByUserId(): Promise<BiologicalProfileRecord | null> {
        return null;
      },
      async getConfirmedLabFlags() {
        return [];
      },
      async getUserStats() {
        return { totalTurns: 5, topSkills: [], lastInteractionAt: null };
      },
    };

    registerPortalRoutes(app, {
      webDir: process.cwd(),
      store: mockPortalStore,
      sessionSecret,
      isProduction: false,
      whatsappBotNumber: '51954750523',
      supportWhatsappNumber: '51941523331',
      monthlyQuotaPlanBasico: 300,
      monthlyQuotaPlanFamiliar: 300,
      leadMaxMessages: 5,
    });

    const token = signSessionToken(
      { role: 'user', sub: user1.id, exp: Date.now() + 60_000 },
      sessionSecret
    );
    const cookieHeader = `${USER_SESSION_COOKIE}=${encodeURIComponent(token)}`;

    // 1. Contraseña incorrecta -> 401
    const badPass = await app.inject({
      method: 'POST',
      url: '/api/portal/change-phone',
      headers: { cookie: cookieHeader },
      payload: { currentPassword: 'WrongPassword', newPhoneNumber: '999888777' },
    });
    expect(badPass.statusCode).toBe(401);

    // 2. Número ya usado por otra cuenta -> 409
    const collision = await app.inject({
      method: 'POST',
      url: '/api/portal/change-phone',
      headers: { cookie: cookieHeader },
      payload: { currentPassword: 'MiClave2026', newPhoneNumber: '942900456' },
    });
    expect(collision.statusCode).toBe(409);

    // 3. Cambio válido -> actualiza phone_number sobre el mismo user_id (preserva historial)
    const ok = await app.inject({
      method: 'POST',
      url: '/api/portal/change-phone',
      headers: { cookie: cookieHeader },
      payload: { currentPassword: 'MiClave2026', newPhoneNumber: '999888777' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().phoneNumber).toBe('51999888777');
    expect(users.get(user1.id)?.phone_number).toBe('51999888777');

    await app.close();
  });
});
