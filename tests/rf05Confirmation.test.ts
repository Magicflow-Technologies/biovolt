import { describe, expect, it } from 'vitest';
import { Rf05Manager } from '../src/agent/guardrails/rf05Manager.js';
import type { LabFlagCode } from '../src/config/constants.js';
import type { LabFlagRepository } from '../src/db/repositories/labFlagRepository.js';
import type { ProfileRepository } from '../src/db/repositories/profileRepository.js';
import type { BiologicalProfileRecord, PendingProfileConfirmation } from '../src/db/types.js';

function createInMemoryRepos() {
  const now = new Date().toISOString();
  let profile: BiologicalProfileRecord = {
    id: 'prof-rf05',
    user_id: 'user-rf05',
    age: 40,
    sex: 'M',
    region_peru: 'Costa',
    baseline_conditions: ['gastritis'],
    medications: [],
    dietary_preferences: {},
    current_goals: null,
    pending_profile_confirmations: [],
    created_at: now,
    updated_at: now,
  };

  const savedFlags: Array<{ flagCode: LabFlagCode; confirmed: boolean }> = [];

  const profileRepo: ProfileRepository = {
    async getOrCreateByUserId() {
      return { ...profile };
    },
    async setPendingConfirmations(_userId, confirmations: PendingProfileConfirmation[]) {
      profile = { ...profile, pending_profile_confirmations: confirmations };
      return { ...profile };
    },
    async appendConfirmedBaselineConditions(_userId, newConditions: string[]) {
      profile = {
        ...profile,
        baseline_conditions: Array.from(new Set([...profile.baseline_conditions, ...newConditions])),
      };
      return { ...profile };
    },
    async updateMetricsAndMemory(_userId, patch) {
      profile = { ...profile, ...patch };
      return { ...profile };
    },
  };

  const labFlagRepo: LabFlagRepository = {
    async getConfirmedFlagsByUserId() {
      return savedFlags.filter((f) => f.confirmed).map((f) => f.flagCode);
    },
    async saveConfirmedLabFlags(_userId, flagCodes, confirmedByUser) {
      for (const code of flagCodes) {
        savedFlags.push({ flagCode: code, confirmed: confirmedByUser });
      }
      return flagCodes;
    },
    async recordSuggestedLabCategory() {
      // noop
    },
  };

  return {
    profileRepo,
    labFlagRepo,
    getProfile: () => profile,
    getSavedFlags: () => savedFlags,
  };
}

describe('Protocolo RF-05: Confirmación Expresa antes de persistir ficha o lab flags', () => {
  it('NO persiste condiciones ni lab flags en la propuesta inicial; solo tras confirmación expresa', async () => {
    const { profileRepo, labFlagRepo, getProfile, getSavedFlags } = createInMemoryRepos();
    const manager = new Rf05Manager(profileRepo, labFlagRepo);

    // 1. Propuesta inicial (ej. examen detecta FLAG_TG_HIGH y condición nueva calculos_vesicula)
    const pending = await manager.stageProposedUpdates('user-rf05', getProfile(), {
      conditions: ['calculos_vesicula'],
      labFlags: ['FLAG_TG_HIGH'],
      source: 'ephemeral_lab',
    });

    expect(pending).toHaveLength(2);
    // Verifica que la ficha viva y user_lab_flags siguen intactas antes de la confirmación
    expect(getProfile().baseline_conditions).toEqual(['gastritis']);
    expect(getSavedFlags()).toEqual([]);

    // 2. Mensaje ambiguo no confirma ni escribe
    const ambiguous = await manager.resolvePendingIfAnswered(
      'user-rf05',
      getProfile(),
      'Gracias por explicarme qué significan los triglicéridos'
    );
    expect(ambiguous.action).toBe('NONE');
    expect(getProfile().baseline_conditions).toEqual(['gastritis']);
    expect(getSavedFlags()).toEqual([]);

    // 3. Confirmación expresa del titular persiste y limpia cola pendiente
    const confirmed = await manager.resolvePendingIfAnswered(
      'user-rf05',
      getProfile(),
      'Sí, confirmo que son míos, guárdalos en mi ficha por favor'
    );
    expect(confirmed.action).toBe('CONFIRMED_AND_PERSISTED');
    expect(confirmed.persistedConditions).toEqual(['calculos_vesicula']);
    expect(confirmed.persistedLabFlags).toEqual(['FLAG_TG_HIGH']);
    expect(getProfile().baseline_conditions).toContain('calculos_vesicula');
    expect(getProfile().pending_profile_confirmations).toEqual([]);
    expect(getSavedFlags()).toEqual([{ flagCode: 'FLAG_TG_HIGH', confirmed: true }]);
  });

  it('descarta pendientes sin tocar la ficha cuando el usuario indica que el examen es de un familiar', async () => {
    const { profileRepo, labFlagRepo, getProfile, getSavedFlags } = createInMemoryRepos();
    const manager = new Rf05Manager(profileRepo, labFlagRepo);

    await manager.stageProposedUpdates('user-rf05', getProfile(), {
      conditions: ['hipertension'],
      labFlags: ['FLAG_BP_HIGH'],
      source: 'ephemeral_lab',
    });

    const rejected = await manager.resolvePendingIfAnswered(
      'user-rf05',
      getProfile(),
      'En realidad es de mi mamá, no lo guardes en mi perfil'
    );

    expect(rejected.action).toBe('REJECTED_OR_THIRD_PARTY_CLEARED');
    expect(getProfile().baseline_conditions).toEqual(['gastritis']);
    expect(getProfile().pending_profile_confirmations).toEqual([]);
    expect(getSavedFlags()).toEqual([]);
  });
});
