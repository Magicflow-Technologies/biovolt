import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateClinicalGuardrails } from '../src/agent/guardrails/clinicalGuardrails.js';
import {
  buildDeterministicIntakeSummary,
  calculateAgeFromBirthDate,
  calculateBmi,
  detectRedFlagInFreeText,
  extractExtraConditionsFromFreeText,
} from '../src/agent/intake/intakeSummaryGenerator.js';
import { SkillLoader } from '../src/agent/loader/skillLoader.js';
import { buildContextCachedMessages } from '../src/agent/promptBuilder/contextCacheBuilder.js';
import { evaluateDeterministicOverrides } from '../src/agent/router/deterministicOverrides.js';
import { evaluateWebTrafficLight } from '../src/web/registerRoute.js';

describe('Ficha Web Completa (3 pasos), Resumen IA y Flujo Directivo Día 1', () => {
  it('calcula edad desde fecha de nacimiento, IMC y extrae triglicéridos/red flags del campo Otros', () => {
    const refNow = new Date('2026-12-17T12:00:00.000Z');
    expect(calculateAgeFromBirthDate('1992-05-10', refNow)).toBe(34);
    expect(calculateBmi(95, 162)).toBe(36.2);

    // "triglicéridos altos" en Otros -> extraído y AMARILLO (apto Fase 1)
    const extra = extractExtraConditionsFromFreeText('Me salieron triglicéridos altos y un poco de hígado graso');
    expect(extra).toContain('trigliceridos_colesterol_altos');
    expect(extra).toContain('higado_graso');
    const yellowEval = evaluateWebTrafficLight([], 34, 'Tengo triglicéridos altos');
    expect(yellowEval.trafficLight).toBe('AMARILLO');
    expect(yellowEval.canProceedToWhatsApp).toBe(true);

    // Red flag escrito en campo abierto "Otros" sin marcar casilla -> ROJO automático
    expect(detectRedFlagInFreeText('Estoy embarazada de 3 meses')).toBe(true);
    expect(detectRedFlagInFreeText('Hago diálisis por insuficiencia renal')).toBe(true);
    const redEval = evaluateWebTrafficLight([], 28, 'Estoy embarazada de 3 meses');
    expect(redEval.trafficLight).toBe('ROJO');
    expect(redEval.status).toBe('BLOQUEADO_ROJO');
    expect(redEval.canProceedToWhatsApp).toBe(false);
  });

  it('genera resumen estratégico de ingreso (Fase 1 Estricta vs Fase 2) y enruta directo a Desayuno+Almuerzo Día 1', async () => {
    const summaryPhase1 = buildDeterministicIntakeSummary({
      fullName: 'Carlos',
      age: 34,
      birthDate: '1992-05-10',
      sex: 'M',
      country: 'Perú',
      regionPeru: 'Costa',
      weightKg: 95,
      heightCm: 162,
      bmi: 36.2,
      primaryGoal: 'Bajar de peso',
      workRoutine: 'CALLE_OBRA',
      cookingMode: 'MENU_CALLE',
      availableCookingTime: 'MENOS_10_MIN',
      breakfastHabit: 'EN_CASA',
      dailyWaterIntake: 'MENOS_3_VASOS',
      mealsPerDay: 3,
      mealSchedule: 'Primera comida: 07:30 · Última comida: 21:00',
      priorDietExperience: 'NUEVO_FASE_1',
      preferredCookingFat: 'MANTECA_CERDO',
      baseStaplesStatus: 'POR_CONSEGUIR',
      conditions: ['trigliceridos_colesterol_altos'],
      otherConditionsText: 'Triglicéridos en 290',
      medications: [],
      trafficLight: 'AMARILLO',
    });

    expect(summaryPhase1).toContain('FASE_1_ESTRICTA');
    expect(summaryPhase1).toContain('36.2');
    expect(summaryPhase1).toContain('DESAYUNO FUERTE');
    expect(summaryPhase1).toContain('Manteca natural de cerdo');
    expect(summaryPhase1).toContain('POR CONSEGUIR');

    const summaryPhase2 = buildDeterministicIntakeSummary({
      fullName: 'Ana',
      age: 30,
      sex: 'F',
      country: 'Colombia',
      regionPeru: null,
      weightKg: 64,
      heightCm: 163,
      bmi: 24.1,
      primaryGoal: 'Desinflamar y energía',
      priorDietExperience: 'MAS_DE_1_MES_FASE_2',
      conditions: [],
      medications: [],
      trafficLight: 'VERDE',
    });
    expect(summaryPhase2).toContain('FASE_2');

    // Con ai_intake_summary, el router carga 03-alimentacion-alta-densidad desde el Turno 1 (LEAD y ONBOARDING)
    const now = new Date().toISOString();
    const user = {
      id: 'u-rich-1',
      phone_number: '51900111222',
      full_name: 'Carlos',
      status: 'ONBOARDING' as const,
      traffic_light: 'AMARILLO' as const,
      phase_started_at: now,
      next_evaluation_at: null,
      baseline_locked: false,
      lead_message_count: 0,
      plan_type: 'PLAN_BASICO' as const,
      subscription_status: 'ACTIVE' as const,
      subscription_expires_at: null,
      monthly_message_count: 0,
      quota_reset_at: now,
      created_at: now,
      updated_at: now,
    };
    const profile = {
      id: 'p-rich-1',
      user_id: user.id,
      age: 34,
      birth_date: '1992-05-10',
      sex: 'M' as const,
      country: 'Perú',
      region_peru: 'Costa' as const,
      weight_kg: 95,
      height_cm: 162,
      bmi: 36.2,
      work_routine: 'CALLE_OBRA' as const,
      cooking_mode: 'MENU_CALLE' as const,
      breakfast_habit: 'EN_CASA' as const,
      prior_diet_experience: 'NUEVO_FASE_1' as const,
      ai_intake_summary: summaryPhase1,
      baseline_conditions: ['trigliceridos_colesterol_altos'],
      medications: [],
      dietary_preferences: {},
      current_goals: 'Bajar de peso',
      pending_profile_confirmations: [],
      created_at: now,
      updated_at: now,
    };

    const route = evaluateDeterministicOverrides({
      user,
      profile,
      messageText: 'Hola, ya completé mi ficha, dame mi Día 1',
      hasClinicalMedia: false,
    });
    expect(route?.primary_skills).toEqual([
      '01-linea-base',
      '02-equilibrio-hidroelectrolitico',
      '03-alimentacion-alta-densidad',
    ]);

    const loader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    await loader.loadAll();
    const built = buildContextCachedMessages({
      skillLoader: loader,
      primarySkills: route!.primary_skills,
      secondarySkills: [],
      user,
      profile,
      labFlags: [],
      guardrails: evaluateClinicalGuardrails(user, profile, []),
      recentMessages: [],
      currentUserMessage: 'Hola, dame mi Día 1',
    });

    expect(built.messages[1]?.content).toContain('RESUMEN ESTRATÉGICO DE INGRESO');
    expect(built.messages[1]?.content).toContain('162 cm · 95 kg · IMC 36.2');
    expect(built.messages[1]?.content).toContain('MENU_CALLE');
    expect(built.messages[1]?.content).toContain('PROHIBIDO recetar "2–3 L de agua sola"');
  });
});
