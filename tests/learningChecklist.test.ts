import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { evaluateClinicalGuardrails } from '../src/agent/guardrails/clinicalGuardrails.js';
import { SkillLoader } from '../src/agent/loader/skillLoader.js';
import {
  detectExplainedConceptsFromReply,
  formatChecklistForPrompt,
  resolveEffectiveChecklist,
} from '../src/agent/memory/learningChecklist.js';
import { extractTurnMemoryUpdate } from '../src/agent/memory/turnMemoryExtractor.js';
import { buildContextCachedMessages } from '../src/agent/promptBuilder/contextCacheBuilder.js';
import type { BiologicalProfileRecord, UserRecord } from '../src/db/types.js';
import { hashPassword } from '../src/web/sessionAuth.js';

describe('Checklist de Conceptos Educativos Dominados (6 pilares)', () => {
  it('marca receta_suero como NO_APLICA si hay hipertensión o alerta renal, y PENDIENTE en usuarios sin candado', () => {
    const normal = resolveEffectiveChecklist({
      rawChecklist: {},
      baselineConditions: ['higado_graso'],
      labFlags: [],
      trafficLight: 'AMARILLO',
    });
    expect(normal.applicableCount).toBe(6);
    expect(normal.explainedCount).toBe(0);
    expect(normal.pendingIds).toContain('receta_suero');

    const hta = resolveEffectiveChecklist({
      rawChecklist: {},
      baselineConditions: ['hipertension'],
      labFlags: [],
      trafficLight: 'ROJO',
    });
    expect(hta.applicableCount).toBe(5);
    const sueroItem = hta.items.find((i) => i.id === 'receta_suero');
    expect(sueroItem?.status).toBe('NO_APLICA');
    expect(hta.pendingIds).not.toContain('receta_suero');
  });

  it('detecta conceptos explicados SOLO cuando se da la explicación real (no cuando solo pregunta)', () => {
    const justQuestion =
      'Hoy desayunas 3 huevos con palta. ¿Quieres que te enseñe cómo preparar el suero casero?';
    expect(detectExplainedConceptsFromReply(justQuestion)).not.toContain('receta_suero');

    const fullSuero =
      'Así se prepara tu suero casero: en 1 litro de agua disuelves ½ cdta de sal rosada los primeros 2 días y jugo de limón al gusto.';
    expect(detectExplainedConceptsFromReply(fullSuero)).toContain('receta_suero');

    const fullMulti =
      'Cocina con manteca natural de cerdo y palta (nunca broaster ni aceite vegetal). En Fase 1 no se cena comida sólida, solo caldo de huesos antes de las 7:00 p. m. La avena queda fuera porque su almidón dispara la insulina.';
    const detected = detectExplainedConceptsFromReply(fullMulti);
    expect(detected).toContain('grasas_reales_vs_malas');
    expect(detected).toContain('cero_cena_y_caldo_7pm');
    expect(detected).toContain('alimentos_falsamente_saludables');
  });

  it('actualiza learning_checklist en extractTurnMemoryUpdate e inyecta el estado en el prompt del agente', async () => {
    const now = new Date().toISOString();
    const user: UserRecord = {
      id: 'u-chk-1',
      phone_number: '51988111222',
      full_name: 'Ana Checklist',
      email: 'ana@example.com',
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
      monthly_message_count: 3,
      quota_reset_at: now,
      created_at: now,
      updated_at: now,
    };

    const profile: BiologicalProfileRecord = {
      id: 'p-chk-1',
      user_id: user.id,
      age: 32,
      sex: 'F',
      country: 'Perú',
      region_peru: 'Costa',
      baseline_conditions: [],
      medications: [],
      dietary_preferences: {},
      current_goals: 'Bajar barriga',
      pending_profile_confirmations: [],
      learning_checklist: {
        cero_cena_y_caldo_7pm: { status: 'EXPLICADO', explained_at: now },
      },
      created_at: now,
      updated_at: now,
    };

    const mockClassifier = {
      classifyJson: vi.fn(async () =>
        JSON.stringify({
          weight_kg: null,
          waist_reference: null,
          diet_intensity: null,
          work_routine: null,
          cooking_mode: null,
          sleep_quality_score: null,
          wakes_up_3am: null,
          afternoon_energy_score: null,
          conversation_summary: 'Ya aprendió la receta del suero casero con sal rosada.',
          newly_explained_concepts: ['receta_suero'],
        })
      ),
    };

    const patch = await extractTurnMemoryUpdate(mockClassifier, {
      profile,
      userMessage: 'Sí, explícame cómo preparo el suero',
      assistantReply:
        'Mezcla 1 litro de agua con ½ cdta de sal rosada los primeros 2 días y limón al gusto, cero azúcar.',
    });

    expect(patch.learning_checklist?.receta_suero?.status).toBe('EXPLICADO');
    expect(patch.learning_checklist?.cero_cena_y_caldo_7pm?.status).toBe('EXPLICADO');

    const updatedProfile: BiologicalProfileRecord = {
      ...profile,
      learning_checklist: patch.learning_checklist,
    };
    const summary = resolveEffectiveChecklist({
      rawChecklist: updatedProfile.learning_checklist,
      baselineConditions: updatedProfile.baseline_conditions,
      trafficLight: user.traffic_light,
    });
    expect(summary.explainedCount).toBe(2);
    expect(formatChecklistForPrompt(summary)).toContain('receta_suero (Suero)');
    expect(formatChecklistForPrompt(summary)).toContain('⏳ PENDIENTES DE EXPLICAR');

    const loader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    await loader.loadAll();
    const built = buildContextCachedMessages({
      skillLoader: loader,
      primarySkills: ['03-alimentacion-alta-densidad'],
      secondarySkills: [],
      user,
      profile: updatedProfile,
      labFlags: [],
      guardrails: evaluateClinicalGuardrails(user, updatedProfile, []),
      recentMessages: [],
      currentUserMessage: '¿Qué almuerzo hoy?',
    });

    expect(built.messages[1]?.content).toContain('CHECKLIST DE CONCEPTOS DOMINADOS POR EL USUARIO');
    expect(built.messages[1]?.content).toContain('Progreso educativo: 2/6 pilares dominados');
  });
});
