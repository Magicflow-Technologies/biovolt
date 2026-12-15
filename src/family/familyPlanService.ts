import { randomBytes } from 'node:crypto';
import type { AppSupabaseClient } from '../db/supabaseClient.js';
import type { TrafficLight, UserRecord, UserStatus } from '../db/types.js';

export type FamilySeatRole = 'OWNER' | 'MEMBER';
export type FamilyMemberStatus = 'ACTIVE' | 'INVITED' | 'REVOKED' | 'SAFETY_BLOCKED';

export interface FamilyGroupRecord {
  id: string;
  owner_user_id: string;
  max_seats: number;
  subscription_status: 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'EXPIRED';
  subscription_expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FamilyGroupMemberRecord {
  id: string;
  group_id: string;
  seat_number: number;
  user_id: string | null;
  seat_role: FamilySeatRole;
  status: FamilyMemberStatus;
  invited_phone: string | null;
  invited_name: string | null;
  invite_token: string | null;
  last_reassigned_at: string | null;
  seat_quota_carried: number;
  created_at: string;
  updated_at: string;
}

export interface FamilyPlanStore {
  getGroupById(groupId: string): Promise<FamilyGroupRecord | null>;
  getGroupByOwnerId(ownerUserId: string): Promise<FamilyGroupRecord | null>;
  getActiveMembershipByUserId(
    userId: string
  ): Promise<{ group: FamilyGroupRecord; member: FamilyGroupMemberRecord } | null>;
  listMembersByGroupId(groupId: string): Promise<FamilyGroupMemberRecord[]>;
  listAllGroupsWithMembers(): Promise<
    Array<{
      group: FamilyGroupRecord;
      members: Array<FamilyGroupMemberRecord & { user?: Pick<UserRecord, 'id' | 'full_name' | 'phone_number' | 'email' | 'status' | 'traffic_light'> | null }>;
    }>
  >;
  createGroup(input: {
    ownerUserId: string;
    maxSeats: number;
    subscriptionStatus: FamilyGroupRecord['subscription_status'];
    subscriptionExpiresAt: string;
  }): Promise<FamilyGroupRecord>;
  updateGroup(
    groupId: string,
    patch: Partial<Pick<FamilyGroupRecord, 'owner_user_id' | 'subscription_status' | 'subscription_expires_at'>>
  ): Promise<FamilyGroupRecord>;
  createMember(input: {
    group_id: string;
    seat_number: number;
    user_id: string | null;
    seat_role: FamilySeatRole;
    status: FamilyMemberStatus;
    invited_phone: string | null;
    invited_name: string | null;
    invite_token: string | null;
    last_reassigned_at: string | null;
    seat_quota_carried: number;
  }): Promise<FamilyGroupMemberRecord>;
  updateMember(
    memberId: string,
    patch: Partial<
      Pick<
        FamilyGroupMemberRecord,
        | 'user_id'
        | 'seat_role'
        | 'status'
        | 'invited_phone'
        | 'invited_name'
        | 'invite_token'
        | 'last_reassigned_at'
        | 'seat_quota_carried'
      >
    >
  ): Promise<FamilyGroupMemberRecord>;
  findInvitedMemberByToken(
    inviteToken: string
  ): Promise<{ group: FamilyGroupRecord; member: FamilyGroupMemberRecord } | null>;
  findUserById(userId: string): Promise<UserRecord | null>;
  findUserByPhone(phoneNumber: string): Promise<UserRecord | null>;
  updateUserSubscriptionFields(
    userId: string,
    fields: Partial<
      Pick<
        UserRecord,
        | 'status'
        | 'plan_type'
        | 'subscription_status'
        | 'subscription_expires_at'
        | 'monthly_message_count'
        | 'quota_reset_at'
        | 'phase_started_at'
        | 'next_evaluation_at'
      >
    >
  ): Promise<UserRecord>;
}

const SEAT_REASSIGN_COOLDOWN_DAYS = 30;

export function normalizePeruPhoneNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 9 && digits.startsWith('9')) {
    return `51${digits}`;
  }
  return digits;
}

export class SupabaseFamilyPlanStore implements FamilyPlanStore {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async getGroupById(groupId: string): Promise<FamilyGroupRecord | null> {
    const { data, error } = await this.supabase
      .from('family_groups')
      .select('*')
      .eq('id', groupId)
      .maybeSingle();
    if (error) throw new Error(`Error leyendo family_groups: ${error.message}`);
    return (data as FamilyGroupRecord | null) ?? null;
  }

  async getGroupByOwnerId(ownerUserId: string): Promise<FamilyGroupRecord | null> {
    const { data, error } = await this.supabase
      .from('family_groups')
      .select('*')
      .eq('owner_user_id', ownerUserId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Error consultando grupo familiar del titular: ${error.message}`);
    return (data as FamilyGroupRecord | null) ?? null;
  }

  async getActiveMembershipByUserId(
    userId: string
  ): Promise<{ group: FamilyGroupRecord; member: FamilyGroupMemberRecord } | null> {
    const { data: member, error } = await this.supabase
      .from('family_group_members')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'ACTIVE')
      .maybeSingle();
    if (error) throw new Error(`Error consultando membresía familiar: ${error.message}`);
    if (!member) return null;

    const group = await this.getGroupById(String(member.group_id));
    if (!group) return null;
    return { group, member: member as FamilyGroupMemberRecord };
  }

  async listMembersByGroupId(groupId: string): Promise<FamilyGroupMemberRecord[]> {
    const { data, error } = await this.supabase
      .from('family_group_members')
      .select('*')
      .eq('group_id', groupId)
      .order('seat_number', { ascending: true })
      .order('updated_at', { ascending: false });
    if (error) throw new Error(`Error listando miembros familiares: ${error.message}`);
    return (data ?? []) as FamilyGroupMemberRecord[];
  }

  async listAllGroupsWithMembers() {
    const [groupsRes, membersRes, usersRes] = await Promise.all([
      this.supabase.from('family_groups').select('*').order('created_at', { ascending: false }).limit(200),
      this.supabase.from('family_group_members').select('*').in('status', ['ACTIVE', 'INVITED']),
      this.supabase.from('users').select('id, full_name, phone_number, email, status, traffic_light').limit(1000),
    ]);

    if (groupsRes.error) throw new Error(`Error listando family_groups: ${groupsRes.error.message}`);
    if (membersRes.error) throw new Error(`Error listando family_group_members: ${membersRes.error.message}`);
    if (usersRes.error) throw new Error(`Error listando usuarios para grupos: ${usersRes.error.message}`);

    const userMap = new Map<
      string,
      Pick<UserRecord, 'id' | 'full_name' | 'phone_number' | 'email' | 'status' | 'traffic_light'>
    >();
    for (const u of usersRes.data ?? []) {
      userMap.set(String(u.id), u as Pick<UserRecord, 'id' | 'full_name' | 'phone_number' | 'email' | 'status' | 'traffic_light'>);
    }

    const membersByGroup = new Map<
      string,
      Array<FamilyGroupMemberRecord & { user?: Pick<UserRecord, 'id' | 'full_name' | 'phone_number' | 'email' | 'status' | 'traffic_light'> | null }>
    >();
    for (const rawM of (membersRes.data ?? []) as FamilyGroupMemberRecord[]) {
      const list = membersByGroup.get(rawM.group_id) ?? [];
      list.push({
        ...rawM,
        user: rawM.user_id ? (userMap.get(rawM.user_id) ?? null) : null,
      });
      membersByGroup.set(rawM.group_id, list);
    }

    return ((groupsRes.data ?? []) as FamilyGroupRecord[]).map((group) => ({
      group,
      members: (membersByGroup.get(group.id) ?? []).sort((a, b) => a.seat_number - b.seat_number),
    }));
  }

  async createGroup(input: {
    ownerUserId: string;
    maxSeats: number;
    subscriptionStatus: FamilyGroupRecord['subscription_status'];
    subscriptionExpiresAt: string;
  }): Promise<FamilyGroupRecord> {
    const { data, error } = await this.supabase
      .from('family_groups')
      .insert({
        owner_user_id: input.ownerUserId,
        max_seats: input.maxSeats,
        subscription_status: input.subscriptionStatus,
        subscription_expires_at: input.subscriptionExpiresAt,
      })
      .select('*')
      .single();
    if (error) throw new Error(`Error creando family_groups: ${error.message}`);
    return data as FamilyGroupRecord;
  }

  async updateGroup(
    groupId: string,
    patch: Partial<Pick<FamilyGroupRecord, 'owner_user_id' | 'subscription_status' | 'subscription_expires_at'>>
  ): Promise<FamilyGroupRecord> {
    const { data, error } = await this.supabase
      .from('family_groups')
      .update(patch)
      .eq('id', groupId)
      .select('*')
      .single();
    if (error) throw new Error(`Error actualizando family_groups: ${error.message}`);
    return data as FamilyGroupRecord;
  }

  async createMember(input: {
    group_id: string;
    seat_number: number;
    user_id: string | null;
    seat_role: FamilySeatRole;
    status: FamilyMemberStatus;
    invited_phone: string | null;
    invited_name: string | null;
    invite_token: string | null;
    last_reassigned_at: string | null;
    seat_quota_carried: number;
  }): Promise<FamilyGroupMemberRecord> {
    const { data, error } = await this.supabase
      .from('family_group_members')
      .insert(input)
      .select('*')
      .single();
    if (error) throw new Error(`Error creando family_group_members: ${error.message}`);
    return data as FamilyGroupMemberRecord;
  }

  async updateMember(
    memberId: string,
    patch: Partial<
      Pick<
        FamilyGroupMemberRecord,
        | 'user_id'
        | 'seat_role'
        | 'status'
        | 'invited_phone'
        | 'invited_name'
        | 'invite_token'
        | 'last_reassigned_at'
        | 'seat_quota_carried'
      >
    >
  ): Promise<FamilyGroupMemberRecord> {
    const { data, error } = await this.supabase
      .from('family_group_members')
      .update(patch)
      .eq('id', memberId)
      .select('*')
      .single();
    if (error) throw new Error(`Error actualizando family_group_members: ${error.message}`);
    return data as FamilyGroupMemberRecord;
  }

  async findInvitedMemberByToken(
    inviteToken: string
  ): Promise<{ group: FamilyGroupRecord; member: FamilyGroupMemberRecord } | null> {
    const { data: member, error } = await this.supabase
      .from('family_group_members')
      .select('*')
      .eq('invite_token', inviteToken)
      .eq('status', 'INVITED')
      .maybeSingle();
    if (error) throw new Error(`Error buscando invitación familiar: ${error.message}`);
    if (!member) return null;

    const group = await this.getGroupById(String(member.group_id));
    if (!group) return null;
    return { group, member: member as FamilyGroupMemberRecord };
  }

  async findUserById(userId: string): Promise<UserRecord | null> {
    const { data, error } = await this.supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw new Error(`Error consultando usuario: ${error.message}`);
    return (data as UserRecord | null) ?? null;
  }

  async findUserByPhone(phoneNumber: string): Promise<UserRecord | null> {
    const { data, error } = await this.supabase
      .from('users')
      .select('*')
      .eq('phone_number', phoneNumber)
      .maybeSingle();
    if (error) throw new Error(`Error buscando usuario por teléfono: ${error.message}`);
    return (data as UserRecord | null) ?? null;
  }

  async updateUserSubscriptionFields(
    userId: string,
    fields: Partial<
      Pick<
        UserRecord,
        | 'status'
        | 'plan_type'
        | 'subscription_status'
        | 'subscription_expires_at'
        | 'monthly_message_count'
        | 'quota_reset_at'
        | 'phase_started_at'
        | 'next_evaluation_at'
      >
    >
  ): Promise<UserRecord> {
    const { data, error } = await this.supabase
      .from('users')
      .update(fields)
      .eq('id', userId)
      .select('*')
      .single();
    if (error) throw new Error(`Error actualizando suscripción de integrante: ${error.message}`);
    return data as UserRecord;
  }
}

export interface FamilySeatView {
  seatNumber: number;
  role: FamilySeatRole;
  status: 'ACTIVE' | 'INVITED' | 'EMPTY';
  displayName: string | null;
  phoneNumber: string | null;
  inviteUrl: string | null;
  whatsappShareUrl: string | null;
  cooldownDaysRemaining: number;
  carriedQuota: number;
  lastSafetyBlockedNote: boolean;
}

export interface UserFamilySummary {
  hasFamilyGroup: boolean;
  role: FamilySeatRole | null;
  groupId: string | null;
  maxSeats: number;
  subscriptionStatus: string | null;
  subscriptionExpiresAt: string | null;
  ownerDisplayName?: string | null;
  mySeatNumber?: number;
  seats: FamilySeatView[];
}

export class FamilyPlanService {
  constructor(private readonly store: FamilyPlanStore) {}

  /**
   * Crea o renueva el grupo familiar del titular y propaga vigencia/cuota a todos
   * los integrantes activos (nunca desbloquea a un usuario en Semáforo ROJO).
   */
  async activateOrRenewFamilyGroupForOwner(input: {
    ownerUserId: string;
    durationDays: number;
    now?: Date;
  }): Promise<{ group: FamilyGroupRecord; renewedMemberUserIds: string[] }> {
    const now = input.now ?? new Date();
    const owner = await this.store.findUserById(input.ownerUserId);
    if (!owner) {
      throw new Error('Titular no encontrado para activar Plan Familiar.');
    }

    let group = await this.store.getGroupByOwnerId(owner.id);
    const baseMs =
      group?.subscription_expires_at && Date.parse(group.subscription_expires_at) > now.getTime()
        ? Date.parse(group.subscription_expires_at)
        : now.getTime();
    const expiresAt = new Date(baseMs + input.durationDays * 86_400_000).toISOString();
    const nextEvalAt = new Date(now.getTime() + 120 * 86_400_000).toISOString();

    if (!group) {
      group = await this.store.createGroup({
        ownerUserId: owner.id,
        maxSeats: 3,
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: expiresAt,
      });
      await this.store.createMember({
        group_id: group.id,
        seat_number: 1,
        user_id: owner.id,
        seat_role: 'OWNER',
        status: 'ACTIVE',
        invited_phone: owner.phone_number,
        invited_name: owner.full_name,
        invite_token: null,
        last_reassigned_at: null,
        seat_quota_carried: 0,
      });
    } else {
      group = await this.store.updateGroup(group.id, {
        subscription_status: 'ACTIVE',
        subscription_expires_at: expiresAt,
      });
    }

    const members = await this.store.listMembersByGroupId(group.id);
    const activeMembers = members.filter((m) => m.status === 'ACTIVE');
    const invitedMembers = members.filter((m) => m.status === 'INVITED');

    // Al renovar ciclo mensual, se resetea la cuota arrastrada de cupos
    for (const m of [...activeMembers, ...invitedMembers]) {
      if (m.seat_quota_carried > 0) {
        await this.store.updateMember(m.id, { seat_quota_carried: 0 });
      }
    }

    const renewedMemberUserIds: string[] = [];
    for (const m of activeMembers) {
      if (!m.user_id) continue;
      const memberUser = await this.store.findUserById(m.user_id);
      if (!memberUser || memberUser.traffic_light === 'ROJO') continue;

      let nextStatus: UserStatus = memberUser.status;
      if (memberUser.status === 'LEAD' || memberUser.status === 'PAUSADO') {
        nextStatus = memberUser.baseline_locked ? 'ACTIVO_FASE_1' : 'ONBOARDING';
      }

      await this.store.updateUserSubscriptionFields(memberUser.id, {
        status: nextStatus,
        plan_type: 'PLAN_FAMILIAR',
        subscription_status: 'ACTIVE',
        subscription_expires_at: expiresAt,
        monthly_message_count: 0,
        quota_reset_at: expiresAt,
        phase_started_at: memberUser.phase_started_at ?? now.toISOString(),
        next_evaluation_at: memberUser.next_evaluation_at ?? nextEvalAt,
      });
      renewedMemberUserIds.push(memberUser.id);
    }

    return { group, renewedMemberUserIds };
  }

  /**
   * Pausa el grupo familiar completo cuando el titular vence o se pausa desde Admin.
   */
  async pauseFamilyGroupForOwner(ownerUserId: string): Promise<{ pausedUserIds: string[] }> {
    const group = await this.store.getGroupByOwnerId(ownerUserId);
    if (!group) return { pausedUserIds: [] };

    await this.store.updateGroup(group.id, { subscription_status: 'PAST_DUE' });
    const members = await this.store.listMembersByGroupId(group.id);
    const pausedUserIds: string[] = [];

    for (const m of members) {
      if (m.status !== 'ACTIVE' || !m.user_id) continue;
      const memberUser = await this.store.findUserById(m.user_id);
      if (!memberUser || memberUser.traffic_light === 'ROJO') continue;

      await this.store.updateUserSubscriptionFields(memberUser.id, {
        status: 'PAUSADO',
        subscription_status: 'PAST_DUE',
      });
      pausedUserIds.push(memberUser.id);
    }

    return { pausedUserIds };
  }

  /**
   * Devuelve el estado del Plan Familiar para el portal /app respetando privacidad total:
   * jamás devuelve condiciones médicas, exámenes, peso ni historial de chat de otros integrantes.
   */
  async getUserFamilySummary(
    userId: string,
    appPublicUrl: string,
    now = new Date()
  ): Promise<UserFamilySummary> {
    const baseUrl = appPublicUrl.replace(/\/$/, '');
    const membership = await this.store.getActiveMembershipByUserId(userId);
    if (!membership) {
      return {
        hasFamilyGroup: false,
        role: null,
        groupId: null,
        maxSeats: 3,
        subscriptionStatus: null,
        subscriptionExpiresAt: null,
        seats: [],
      };
    }

    const { group, member } = membership;
    if (member.seat_role !== 'OWNER') {
      const owner = await this.store.findUserById(group.owner_user_id);
      return {
        hasFamilyGroup: true,
        role: 'MEMBER',
        groupId: group.id,
        maxSeats: group.max_seats,
        subscriptionStatus: group.subscription_status,
        subscriptionExpiresAt: group.subscription_expires_at,
        ownerDisplayName: owner?.full_name ?? 'Titular del Plan Familiar',
        mySeatNumber: member.seat_number,
        seats: [],
      };
    }

    const allMembers = await this.store.listMembersByGroupId(group.id);
    const seats: FamilySeatView[] = [];

    for (let seatNum = 1; seatNum <= group.max_seats; seatNum += 1) {
      const seatHistory = allMembers.filter((m) => m.seat_number === seatNum);
      const current = seatHistory.find((m) => m.status === 'ACTIVE' || m.status === 'INVITED');
      const latestRecord = seatHistory[0];

      // Cooldown de 30 días basado en última reasignación válida (ignora SAFETY_BLOCKED)
      let cooldownDaysRemaining = 0;
      const lastReassignRecord = seatHistory.find(
        (m) => m.last_reassigned_at && m.status !== 'SAFETY_BLOCKED'
      );
      if (lastReassignRecord?.last_reassigned_at) {
        const elapsedMs = now.getTime() - Date.parse(lastReassignRecord.last_reassigned_at);
        const cooldownMs = SEAT_REASSIGN_COOLDOWN_DAYS * 86_400_000;
        if (elapsedMs < cooldownMs) {
          cooldownDaysRemaining = Math.ceil((cooldownMs - elapsedMs) / 86_400_000);
        }
      }

      if (!current) {
        const lastCarried = latestRecord?.seat_quota_carried ?? 0;
        seats.push({
          seatNumber: seatNum,
          role: seatNum === 1 ? 'OWNER' : 'MEMBER',
          status: 'EMPTY',
          displayName: null,
          phoneNumber: null,
          inviteUrl: null,
          whatsappShareUrl: null,
          cooldownDaysRemaining,
          carriedQuota: lastCarried,
          lastSafetyBlockedNote: latestRecord?.status === 'SAFETY_BLOCKED',
        });
        continue;
      }

      let displayName = current.invited_name;
      let phoneNumber = current.invited_phone;
      if (current.user_id) {
        const linkedUser = await this.store.findUserById(current.user_id);
        if (linkedUser) {
          displayName = linkedUser.full_name ?? displayName;
          phoneNumber = linkedUser.phone_number;
        }
      }

      const inviteUrl =
        current.status === 'INVITED' && current.invite_token
          ? `${baseUrl}/registro?invite=${encodeURIComponent(current.invite_token)}`
          : null;
      const whatsappShareUrl =
        inviteUrl && phoneNumber
          ? `https://wa.me/${phoneNumber.replace(/\D/g, '')}?text=${encodeURIComponent(
              `¡Hola ${displayName ?? ''}! Te compartí un cupo en nuestro Plan Familiar de BioVolt (chat 100 % privado). Completa tu ficha aquí para activar tu acceso sin pagar nada: ${inviteUrl}`
            )}`
          : null;

      seats.push({
        seatNumber: seatNum,
        role: current.seat_role,
        status: current.status === 'ACTIVE' ? 'ACTIVE' : 'INVITED',
        displayName: displayName ?? null,
        phoneNumber: phoneNumber ?? null,
        inviteUrl,
        whatsappShareUrl,
        cooldownDaysRemaining,
        carriedQuota: current.seat_quota_carried,
        lastSafetyBlockedNote: false,
      });
    }

    return {
      hasFamilyGroup: true,
      role: 'OWNER',
      groupId: group.id,
      maxSeats: group.max_seats,
      subscriptionStatus: group.subscription_status,
      subscriptionExpiresAt: group.subscription_expires_at,
      mySeatNumber: member.seat_number,
      seats,
    };
  }

  /**
   * Asigna o reemplaza un integrante en un asiento de acompañante (2 o 3).
   * - Privacidad total: nunca sobrescribe el teléfono del familiar saliente; lo desvincula (REVOKED -> PAUSADO).
   * - Anti-abuso #1: máximo 1 reemplazo cada 30 días por cupo (salvo que el anterior haya salido SAFETY_BLOCKED).
   * - Anti-abuso #2: el nuevo integrante hereda los mensajes ya consumidos este mes en ese cupo.
   */
  async assignOrReplaceSeat(input: {
    ownerUserId: string;
    seatNumber: number;
    memberName: string;
    memberPhone: string;
    appPublicUrl: string;
    now?: Date;
  }): Promise<{
    mode: 'ACTIVATED_EXISTING' | 'INVITED_NEW' | 'SAFETY_BLOCKED_NEUTRAL';
    message: string;
    inviteUrl?: string;
    whatsappShareUrl?: string;
    carriedQuota: number;
  }> {
    const now = input.now ?? new Date();
    const baseUrl = input.appPublicUrl.replace(/\/$/, '');

    const group = await this.store.getGroupByOwnerId(input.ownerUserId);
    if (!group) {
      throw new Error('No eres titular de un Plan Familiar activo.');
    }
    if (
      group.subscription_status !== 'ACTIVE' ||
      (group.subscription_expires_at && Date.parse(group.subscription_expires_at) < now.getTime())
    ) {
      throw new Error('Tu Plan Familiar no está activo o venció. Renuévalo primero para gestionar cupos.');
    }
    if (input.seatNumber < 2 || input.seatNumber > group.max_seats) {
      throw new Error(`Solo puedes asignar o reemplazar los cupos de acompañantes (2 a ${group.max_seats}).`);
    }

    const normalizedPhone = normalizePeruPhoneNumber(input.memberPhone);
    if (normalizedPhone.length < 10 || normalizedPhone.length > 15) {
      throw new Error('Ingresa un número de WhatsApp válido (ej. 987654321 o 51987654321).');
    }

    const cleanName = input.memberName.trim();
    if (cleanName.length < 2) {
      throw new Error('Ingresa el nombre del familiar o acompañante.');
    }

    const owner = await this.store.findUserById(input.ownerUserId);
    if (owner && owner.phone_number === normalizedPhone) {
      throw new Error('Ese es tu propio número de titular; ingresa el número de tu acompañante.');
    }

    const allMembers = await this.store.listMembersByGroupId(group.id);
    const duplicateInOtherSeat = allMembers.find(
      (m) =>
        m.seat_number !== input.seatNumber &&
        (m.status === 'ACTIVE' || m.status === 'INVITED') &&
        m.invited_phone === normalizedPhone
    );
    if (duplicateInOtherSeat) {
      throw new Error('Ese número ya está asignado a otro cupo de tu grupo familiar.');
    }

    const seatHistory = allMembers.filter((m) => m.seat_number === input.seatNumber);
    const currentSeat = seatHistory.find((m) => m.status === 'ACTIVE' || m.status === 'INVITED');

    // Anti-abuso #1: Cooldown de 30 días cuando se REEMPLAZA a un miembro activo
    const isReplacementOfActive = Boolean(currentSeat && currentSeat.status === 'ACTIVE');
    const lastReassignRecord = seatHistory.find(
      (m) => m.last_reassigned_at && m.status !== 'SAFETY_BLOCKED'
    );
    if (lastReassignRecord?.last_reassigned_at) {
      const elapsedMs = now.getTime() - Date.parse(lastReassignRecord.last_reassigned_at);
      const cooldownMs = SEAT_REASSIGN_COOLDOWN_DAYS * 86_400_000;
      if (elapsedMs < cooldownMs) {
        const remainingDays = Math.ceil((cooldownMs - elapsedMs) / 86_400_000);
        throw new Error(
          `Este cupo ya fue cambiado recientemente. Por seguridad del Plan Familiar, podrás cambiarlo nuevamente en ${remainingDays} día(s).`
        );
      }
    }

    // Verificar si el número destino ya existe en BioVolt ANTES de desvincular al saliente
    const existingTarget = await this.store.findUserByPhone(normalizedPhone);
    if (existingTarget) {
      const otherMembership = await this.store.getActiveMembershipByUserId(existingTarget.id);
      if (otherMembership && otherMembership.group.id !== group.id) {
        throw new Error('Ese número ya pertenece a otro Plan Familiar activo.');
      }
      if (existingTarget.traffic_light === 'ROJO') {
        // Privacidad estricta: NO revelar condición médica al titular ni gastar cooldown
        return {
          mode: 'SAFETY_BLOCKED_NEUTRAL',
          message:
            'Ese número no puede activarse automáticamente por nuestro filtro de seguridad clínica. Puedes asignar este cupo a otra persona sin consumir tu cambio mensual.',
          carriedQuota: currentSeat?.seat_quota_carried ?? 0,
        };
      }
    }

    // Anti-abuso #2: Calcular mensajes ya usados este mes en este cupo
    let carriedQuota = currentSeat?.seat_quota_carried ?? seatHistory[0]?.seat_quota_carried ?? 0;
    if (currentSeat) {
      if (currentSeat.status === 'ACTIVE' && currentSeat.user_id) {
        const outgoingUser = await this.store.findUserById(currentSeat.user_id);
        if (outgoingUser) {
          carriedQuota = Math.max(carriedQuota, outgoingUser.monthly_message_count);
          if (outgoingUser.traffic_light !== 'ROJO') {
            await this.store.updateUserSubscriptionFields(outgoingUser.id, {
              status: 'PAUSADO',
              subscription_status: 'PAST_DUE',
            });
          }
        }
      }
      await this.store.updateMember(currentSeat.id, {
        status: 'REVOKED',
        invite_token: null,
        seat_quota_carried: carriedQuota,
      });
    }

    const reassignTimestamp = isReplacementOfActive ? now.toISOString() : null;
    const expiresAt =
      group.subscription_expires_at ?? new Date(now.getTime() + 30 * 86_400_000).toISOString();
    const nextEvalAt = new Date(now.getTime() + 120 * 86_400_000).toISOString();

    if (existingTarget) {
      // Ya tiene cuenta y ficha propia -> activarlo directamente respetando su historial y cuota heredada
      await this.store.createMember({
        group_id: group.id,
        seat_number: input.seatNumber,
        user_id: existingTarget.id,
        seat_role: 'MEMBER',
        status: 'ACTIVE',
        invited_phone: existingTarget.phone_number,
        invited_name: existingTarget.full_name ?? cleanName,
        invite_token: null,
        last_reassigned_at: reassignTimestamp,
        seat_quota_carried: carriedQuota,
      });

      const nextStatus: UserStatus =
        existingTarget.status === 'LEAD' || existingTarget.status === 'PAUSADO'
          ? existingTarget.baseline_locked
            ? 'ACTIVO_FASE_1'
            : 'ONBOARDING'
          : existingTarget.status;

      await this.store.updateUserSubscriptionFields(existingTarget.id, {
        status: nextStatus,
        plan_type: 'PLAN_FAMILIAR',
        subscription_status: 'ACTIVE',
        subscription_expires_at: expiresAt,
        monthly_message_count: carriedQuota,
        quota_reset_at: expiresAt,
        phase_started_at: existingTarget.phase_started_at ?? now.toISOString(),
        next_evaluation_at: existingTarget.next_evaluation_at ?? nextEvalAt,
      });

      return {
        mode: 'ACTIVATED_EXISTING',
        message: `¡Listo! ${existingTarget.full_name ?? cleanName} ya tenía registro en BioVolt y quedó activo de inmediato en el Cupo ${input.seatNumber} con su propio chat privado.`,
        carriedQuota,
      };
    }

    // Número nuevo -> crear invitación privada para que complete su propia clave y Semáforo de Seguridad
    const inviteToken = randomBytes(18).toString('hex');
    await this.store.createMember({
      group_id: group.id,
      seat_number: input.seatNumber,
      user_id: null,
      seat_role: 'MEMBER',
      status: 'INVITED',
      invited_phone: normalizedPhone,
      invited_name: cleanName,
      invite_token: inviteToken,
      last_reassigned_at: reassignTimestamp,
      seat_quota_carried: carriedQuota,
    });

    const inviteUrl = `${baseUrl}/registro?invite=${encodeURIComponent(inviteToken)}`;
    const whatsappShareUrl = `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(
      `¡Hola ${cleanName}! Te compartí un cupo en nuestro Plan Familiar de BioVolt (chat 100 % privado). Completa tu ficha aquí para activar tu acceso sin pagar nada: ${inviteUrl}`
    )}`;

    return {
      mode: 'INVITED_NEW',
      message: `Cupo ${input.seatNumber} reservado para ${cleanName}. Compártele el enlace privado por WhatsApp para que cree su contraseña y complete su filtro de seguridad.`,
      inviteUrl,
      whatsappShareUrl,
      carriedQuota,
    };
  }

  /**
   * Llamado desde POST /api/register cuando un familiar invitado completa su propio registro.
   */
  async claimFamilyInvite(input: {
    inviteToken: string;
    userId: string;
    trafficLight: TrafficLight;
    now?: Date;
  }): Promise<{ claimed: boolean; safetyBlocked: boolean; subscriptionExpiresAt?: string | null }> {
    const now = input.now ?? new Date();
    const found = await this.store.findInvitedMemberByToken(input.inviteToken);
    if (!found) {
      return { claimed: false, safetyBlocked: false };
    }

    const { group, member } = found;
    if (
      group.subscription_status !== 'ACTIVE' ||
      (group.subscription_expires_at && Date.parse(group.subscription_expires_at) < now.getTime())
    ) {
      return { claimed: false, safetyBlocked: false };
    }

    if (input.trafficLight === 'ROJO') {
      // Liberar el cupo sin afectar cooldown del titular ni exponer motivo clínico
      await this.store.updateMember(member.id, {
        status: 'SAFETY_BLOCKED',
        user_id: input.userId,
        invite_token: null,
        last_reassigned_at: null,
      });
      return { claimed: false, safetyBlocked: true };
    }

    const expiresAt =
      group.subscription_expires_at ?? new Date(now.getTime() + 30 * 86_400_000).toISOString();
    const nextEvalAt = new Date(now.getTime() + 120 * 86_400_000).toISOString();

    await this.store.updateMember(member.id, {
      user_id: input.userId,
      status: 'ACTIVE',
      invite_token: null,
    });

    await this.store.updateUserSubscriptionFields(input.userId, {
      status: 'ONBOARDING',
      plan_type: 'PLAN_FAMILIAR',
      subscription_status: 'ACTIVE',
      subscription_expires_at: expiresAt,
      monthly_message_count: member.seat_quota_carried,
      quota_reset_at: expiresAt,
      phase_started_at: now.toISOString(),
      next_evaluation_at: nextEvalAt,
    });

    return { claimed: true, safetyBlocked: false, subscriptionExpiresAt: expiresAt };
  }

  /**
   * Exclusivo del Panel Admin: transfiere la titularidad de pago del grupo familiar
   * a otro integrante (ej. pérdida de celular, accidente o fallecimiento del titular original).
   * NUNCA expone historial de chats ni datos médicos entre usuarios.
   */
  async transferGroupOwnership(input: {
    groupId: string;
    newOwnerUserId: string;
    removePreviousOwner?: boolean;
  }): Promise<{ group: FamilyGroupRecord; previousOwnerUserId: string; newOwnerUserId: string }> {
    const group = await this.store.getGroupById(input.groupId);
    if (!group) {
      throw new Error('Grupo familiar no encontrado.');
    }
    if (group.owner_user_id === input.newOwnerUserId) {
      throw new Error('Ese usuario ya es el titular actual de este grupo.');
    }

    const newOwner = await this.store.findUserById(input.newOwnerUserId);
    if (!newOwner) {
      throw new Error('El nuevo titular seleccionado no existe.');
    }

    const members = await this.store.listMembersByGroupId(group.id);
    const activeMembers = members.filter((m) => m.status === 'ACTIVE');
    const prevOwnerMember = activeMembers.find((m) => m.user_id === group.owner_user_id);
    const newOwnerMember = activeMembers.find((m) => m.user_id === newOwner.id);

    if (!newOwnerMember) {
      throw new Error(
        'El nuevo titular debe ser uno de los integrantes activos del mismo grupo familiar.'
      );
    }

    const previousOwnerUserId = group.owner_user_id;

    // 1. Actualizar dueño del grupo en family_groups
    const updatedGroup = await this.store.updateGroup(group.id, {
      owner_user_id: newOwner.id,
    });

    // 2. Actualizar roles de asiento (sin tocar historiales ni fichas médicas)
    if (prevOwnerMember) {
      if (input.removePreviousOwner) {
        await this.store.updateMember(prevOwnerMember.id, {
          status: 'REVOKED',
          seat_role: 'MEMBER',
        });
        const prevUser = await this.store.findUserById(previousOwnerUserId);
        if (prevUser && prevUser.traffic_light !== 'ROJO') {
          await this.store.updateUserSubscriptionFields(previousOwnerUserId, {
            status: 'PAUSADO',
            subscription_status: 'PAST_DUE',
          });
        }
      } else {
        await this.store.updateMember(prevOwnerMember.id, {
          seat_role: 'MEMBER',
        });
      }
    }

    await this.store.updateMember(newOwnerMember.id, {
      seat_role: 'OWNER',
      status: 'ACTIVE',
    });

    return {
      group: updatedGroup,
      previousOwnerUserId,
      newOwnerUserId: newOwner.id,
    };
  }

  async listAllFamilyGroupsForAdmin() {
    const raw = await this.store.listAllGroupsWithMembers();
    return raw.map(({ group, members }) => {
      const ownerMember = members.find((m) => m.user_id === group.owner_user_id);
      return {
        id: group.id,
        ownerUserId: group.owner_user_id,
        ownerName: ownerMember?.user?.full_name ?? ownerMember?.invited_name ?? 'Titular',
        ownerPhone: ownerMember?.user?.phone_number ?? ownerMember?.invited_phone ?? '',
        maxSeats: group.max_seats,
        subscriptionStatus: group.subscription_status,
        subscriptionExpiresAt: group.subscription_expires_at,
        members: members.map((m) => ({
          id: m.id,
          seatNumber: m.seat_number,
          seatRole: m.seat_role,
          status: m.status,
          userId: m.user_id,
          displayName: m.user?.full_name ?? m.invited_name ?? 'Sin nombre',
          phoneNumber: m.user?.phone_number ?? m.invited_phone ?? '',
          email: m.user?.email ?? null,
        })),
      };
    });
  }
}
