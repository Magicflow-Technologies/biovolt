import { randomUUID } from 'node:crypto';
import { normalizeLabFlagCode, type LabFlagCode } from '../../config/constants.js';
import type { LabFlagRepository } from '../../db/repositories/labFlagRepository.js';
import type { ProfileRepository } from '../../db/repositories/profileRepository.js';
import type {
  BiologicalProfileRecord,
  PendingProfileConfirmation,
} from '../../db/types.js';

function normalizeSpanishText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const THIRD_PARTY_PATTERNS: readonly RegExp[] = [
  /\b(es\s+de\s+mi|para\s+mi|a\s+mi)\s+(mama|papa|madre|padre|espos[oa]|pareja|hij[oa]|herman[oa]|abuel[oa]|suegr[oa]|ti[oa]|amig[oa])\b/i,
  /\b(mi\s+(mama|papa|madre|padre|espos[oa]|hij[oa]|herman[oa]|abuel[oa])\s+(tiene|sufre|le\s+salio|toma|esta))\b/i,
];

const EXPLICIT_CONFIRM_PATTERN =
  /^(si|claro|confirmo|correcto|exacto|por\s+favor|dale|ok|de\s+acuerdo|guardal[oa]s?|actualizal[oa]|es\s+mi[oa]|son\s+mios)\b/i;

const EXPLICIT_REJECT_PATTERN =
  /\b(no\s+lo\s+guardes|no\s+guardes|no\s+es\s+mio|no\s+son\s+mios|cancela|descarta|es\s+para\s+otra\s+persona|es\s+de\s+un\s+familiar)\b/i;

export interface Rf05ResolutionResult {
  action: 'NONE' | 'CONFIRMED_AND_PERSISTED' | 'REJECTED_OR_THIRD_PARTY_CLEARED';
  persistedConditions: string[];
  persistedLabFlags: LabFlagCode[];
  remainingPending: PendingProfileConfirmation[];
}

export function mentionsThirdParty(text: string): boolean {
  const normalized = normalizeSpanishText(text);
  return THIRD_PARTY_PATTERNS.some((p) => p.test(normalized));
}

export function isExplicitUserConfirmation(text: string): boolean {
  const normalized = normalizeSpanishText(text);
  if (mentionsThirdParty(normalized) || EXPLICIT_REJECT_PATTERN.test(normalized)) {
    return false;
  }
  return EXPLICIT_CONFIRM_PATTERN.test(normalized);
}

export function isExplicitRejectionOrThirdParty(text: string): boolean {
  const normalized = normalizeSpanishText(text);
  return mentionsThirdParty(normalized) || EXPLICIT_REJECT_PATTERN.test(normalized);
}

/**
 * Gestor del Protocolo RF-05:
 * - Ninguna nueva condición biológica ni código de laboratorio se persiste sin confirmación expresa.
 * - Primero se encola en `biological_profiles.pending_profile_confirmations`.
 * - Solo tras confirmación explícita del titular se escribe en `baseline_conditions` y/o `user_lab_flags`.
 */
export class Rf05Manager {
  constructor(
    private readonly profileRepo: ProfileRepository,
    private readonly labFlagRepo: LabFlagRepository
  ) {}

  /**
   * Propone nuevas condiciones o códigos de laboratorio en cola pendiente (NO persiste aún en la ficha).
   */
  async stageProposedUpdates(
    userId: string,
    profile: BiologicalProfileRecord,
    proposals: {
      conditions?: string[];
      labFlags?: string[];
      source: 'conversation' | 'ephemeral_lab';
    }
  ): Promise<PendingProfileConfirmation[]> {
    const existingConditions = new Set(
      profile.baseline_conditions.map((c) => c.trim().toLowerCase())
    );
    const pendingMap = new Map<string, PendingProfileConfirmation>();

    for (const item of profile.pending_profile_confirmations) {
      pendingMap.set(`${item.kind}:${item.value}`, item);
    }

    const now = new Date().toISOString();

    for (const rawCond of proposals.conditions ?? []) {
      const normalized = rawCond.trim().toLowerCase();
      if (!normalized || existingConditions.has(normalized)) {
        continue;
      }
      const key = `baseline_condition:${normalized}`;
      if (!pendingMap.has(key)) {
        pendingMap.set(key, {
          id: randomUUID(),
          kind: 'baseline_condition',
          value: normalized,
          label: normalized.replace(/_/g, ' '),
          source: proposals.source,
          proposed_at: now,
        });
      }
    }

    for (const rawFlag of proposals.labFlags ?? []) {
      const normalizedFlag = normalizeLabFlagCode(rawFlag);
      if (!normalizedFlag) {
        continue;
      }
      const key = `lab_flag:${normalizedFlag}`;
      if (!pendingMap.has(key)) {
        pendingMap.set(key, {
          id: randomUUID(),
          kind: 'lab_flag',
          value: normalizedFlag,
          label: normalizedFlag,
          source: proposals.source,
          proposed_at: now,
        });
      }
    }

    const updatedList = Array.from(pendingMap.values());
    await this.profileRepo.setPendingConfirmations(userId, updatedList);
    return updatedList;
  }

  /**
   * Evalúa el mensaje actual del usuario frente a `pending_profile_confirmations`.
   * Solo escribe en `baseline_conditions` y `user_lab_flags` si hay confirmación expresa.
   */
  async resolvePendingIfAnswered(
    userId: string,
    profile: BiologicalProfileRecord,
    userMessage: string
  ): Promise<Rf05ResolutionResult> {
    const pending = profile.pending_profile_confirmations;
    if (!pending || pending.length === 0) {
      return {
        action: 'NONE',
        persistedConditions: [],
        persistedLabFlags: [],
        remainingPending: [],
      };
    }

    if (isExplicitRejectionOrThirdParty(userMessage)) {
      await this.profileRepo.setPendingConfirmations(userId, []);
      return {
        action: 'REJECTED_OR_THIRD_PARTY_CLEARED',
        persistedConditions: [],
        persistedLabFlags: [],
        remainingPending: [],
      };
    }

    if (!isExplicitUserConfirmation(userMessage)) {
      return {
        action: 'NONE',
        persistedConditions: [],
        persistedLabFlags: [],
        remainingPending: pending,
      };
    }

    const conditionsToPersist = pending
      .filter((item) => item.kind === 'baseline_condition')
      .map((item) => item.value);

    const flagsToPersist = pending
      .filter((item) => item.kind === 'lab_flag')
      .map((item) => normalizeLabFlagCode(item.value))
      .filter((code): code is LabFlagCode => code !== null);

    if (conditionsToPersist.length > 0) {
      await this.profileRepo.appendConfirmedBaselineConditions(userId, conditionsToPersist);
    }

    if (flagsToPersist.length > 0) {
      await this.labFlagRepo.saveConfirmedLabFlags(userId, flagsToPersist, true);
    }

    await this.profileRepo.setPendingConfirmations(userId, []);

    return {
      action: 'CONFIRMED_AND_PERSISTED',
      persistedConditions: conditionsToPersist,
      persistedLabFlags: flagsToPersist,
      remainingPending: [],
    };
  }
}
