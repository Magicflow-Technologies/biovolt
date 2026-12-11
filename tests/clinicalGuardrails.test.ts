import { describe, expect, it } from 'vitest';
import {
  evaluateClinicalGuardrails,
  validateResponseAgainstGuardrails,
} from '../src/agent/guardrails/clinicalGuardrails.js';
import type { BiologicalProfileRecord, UserRecord } from '../src/db/types.js';

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  const now = new Date().toISOString();
  return {
    id: 'user-guard-1',
    phone_number: '51911111111',
    full_name: 'Ana',
    status: 'ACTIVO_FASE_1',
    traffic_light: 'VERDE',
    phase_started_at: now,
    next_evaluation_at: null,
    baseline_locked: true,
    lead_message_count: 0,
    plan_type: 'PLAN_BASICO',
    subscription_status: 'ACTIVE',
    subscription_expires_at: null,
    monthly_message_count: 0,
    quota_reset_at: now,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeProfile(overrides: Partial<BiologicalProfileRecord> = {}): BiologicalProfileRecord {
  const now = new Date().toISOString();
  return {
    id: 'prof-guard-1',
    user_id: 'user-guard-1',
    age: 50,
    sex: 'F',
    region_peru: 'Sierra',
    baseline_conditions: [],
    medications: [],
    dietary_preferences: {},
    current_goals: null,
    pending_profile_confirmations: [],
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe('Candados Clínicos Duros (Hardcoded Backend)', () => {
  it('bloquea totalmente sal alta / suero hipertónico / bicarbonato en hipertensión y alerta renal', () => {
    const evalBp = evaluateClinicalGuardrails(
      makeUser(),
      makeProfile({ baseline_conditions: ['hipertension'] }),
      []
    );
    expect(evalBp.blockHighSodium).toBe(true);
    expect(evalBp.forcedTrafficLight).toBe('ROJO');
    expect(evalBp.activeCodes).toContain('BLOCK_HIGH_SODIUM');
    expect(evalBp.promptInjectionBlock).toContain('BLOQUEO TOTAL DE SODIO');

    const evalRenalFlag = evaluateClinicalGuardrails(
      makeUser(),
      makeProfile(),
      ['FLAG_RENAL_ALERT']
    );
    expect(evalRenalFlag.blockHighSodium).toBe(true);
    expect(evalRenalFlag.forcedTrafficLight).toBe('ROJO');

    // Post-validación: bloquea si el LLM intenta sugerir suero con sal o bicarbonato
    const unsafeCheck = validateResponseAgainstGuardrails(
      'Te recomiendo preparar un suero con sal de 6 gramos de sal por litro y una cucharadita de bicarbonato.',
      evalRenalFlag
    );
    expect(unsafeCheck.safe).toBe(false);
    expect(unsafeCheck.violatedRules).toContain('BLOCK_HIGH_SODIUM');
    expect(unsafeCheck.safeFallbackResponse).toContain('bloqueado el suero con carga alta de sal');

    // Permite explicar la prohibición sin falso positivo
    const safeExplanation = validateResponseAgainstGuardrails(
      'Por seguridad con tu alerta renal, suspendemos el suero con sal y no uses bicarbonato; toma solo agua limpia.',
      evalRenalFlag
    );
    expect(safeExplanation.safe).toBe(true);
  });

  it('fuerza semáforo ROJO y BLOQUEADO_ROJO automático en trasplantados / inmunosupresores', () => {
    const evalTransplant = evaluateClinicalGuardrails(
      makeUser({ status: 'ACTIVO_FASE_2', traffic_light: 'VERDE' }),
      makeProfile({ baseline_conditions: ['trasplante_inmunosupresores'] }),
      []
    );

    expect(evalTransplant.forcedTrafficLight).toBe('ROJO');
    expect(evalTransplant.forcedStatus).toBe('BLOQUEADO_ROJO');
    expect(evalTransplant.blockIntensiveProtocols).toBe(true);
    expect(evalTransplant.blockHighSodium).toBe(true);
    expect(evalTransplant.activeCodes).toContain('TRANSPLANT_AUTO_RED');
    expect(evalTransplant.promptInjectionBlock).toContain('TRASPLANTE/INMUNOSUPRESORES');
  });

  it('bloquea hierbas colagogas en calculos_vesicula', () => {
    const evalGallstones = evaluateClinicalGuardrails(
      makeUser(),
      makeProfile({ baseline_conditions: ['calculos_vesicula'] }),
      []
    );
    expect(evalGallstones.blockCholagogues).toBe(true);
    expect(evalGallstones.activeCodes).toContain('BLOCK_CHOLAGOGUES_AND_HEAVY_FAT');

    const unsafe = validateResponseAgainstGuardrails(
      'Puedes tomar una infusión de boldo después del almuerzo para ayudar a tu digestión.',
      evalGallstones
    );
    expect(unsafe.safe).toBe(false);
    expect(unsafe.violatedRules).toContain('BLOCK_CHOLAGOGUES_AND_HEAVY_FAT');
  });

  it('bloquea ayunos en embarazo/lactancia o menores de 2 años y bloquea tocar medicación en diabetes/somníferos', () => {
    const evalPregnant = evaluateClinicalGuardrails(
      makeUser(),
      makeProfile({ baseline_conditions: ['embarazo_lactancia'] }),
      []
    );
    expect(evalPregnant.blockFastingAndRestrictive).toBe(true);
    expect(evalPregnant.forcedTrafficLight).toBe('ROJO');

    const evalInfant = evaluateClinicalGuardrails(
      makeUser(),
      makeProfile({ age: 1 }),
      []
    );
    expect(evalInfant.blockFastingAndRestrictive).toBe(true);

    const evalMeds = evaluateClinicalGuardrails(
      makeUser(),
      makeProfile({ baseline_conditions: ['diabetes_medicada'], medications: ['clonazepam 0.5mg'] }),
      []
    );
    expect(evalMeds.blockMedicationChanges).toBe(true);
    const unsafeMeds = validateResponseAgainstGuardrails(
      'Si duermes mejor hoy, deja de tomar tu clonazepam esta semana.',
      evalMeds
    );
    expect(unsafeMeds.safe).toBe(false);
    expect(unsafeMeds.violatedRules).toContain('BLOCK_MEDICATION_MODIFICATION');
  });
});
