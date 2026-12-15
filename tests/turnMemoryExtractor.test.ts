import { describe, expect, it } from 'vitest';
import {
  extractDeterministicMetrics,
  extractTurnMemoryUpdate,
} from '../src/agent/memory/turnMemoryExtractor.js';
import type { BiologicalProfileRecord } from '../src/db/types.js';

function makeProfile(overrides: Partial<BiologicalProfileRecord> = {}): BiologicalProfileRecord {
  const now = new Date().toISOString();
  return {
    id: 'p-mem-1',
    user_id: 'u-mem-1',
    age: 34,
    sex: 'M',
    region_peru: 'Costa',
    baseline_conditions: [],
    medications: [],
    dietary_preferences: {},
    current_goals: 'Bajar de peso',
    pending_profile_confirmations: [],
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe('TurnMemoryExtractor (Peso, Cintura, Nivel y Resumen Vivo del Hilo)', () => {
  it('extrae de forma determinista peso aproximado, cintura en cuartas/talla y nivel de dieta', () => {
    const res1 = extractDeterministicMetrics(
      'Peso unos 84.5 kilos, mi cintura mide como 4 cuartas y quiero ir con nivel estricto'
    );
    expect(res1.weight_kg).toBe(84.5);
    expect(res1.waist_reference).toBe('4 cuartas');
    expect(res1.diet_intensity).toBe('ESTRICTO');

    const res2 = extractDeterministicMetrics('Uso talla 34 de pantalón y prefiero nivel moderado');
    expect(res2.waist_reference).toBe('talla 34');
    expect(res2.diet_intensity).toBe('MODERADO');

    expect(
      extractDeterministicMetrics('En casa compartimos la misma olla con toda la familia').cooking_mode
    ).toBe('OLLA_FAMILIAR');
    expect(
      extractDeterministicMetrics('Vivo solo y cocino aparte para mí').cooking_mode
    ).toBe('COCINA_SEPARADA');
    expect(
      extractDeterministicMetrics('Casi siempre almuerzo menú en la calle').cooking_mode
    ).toBe('MENU_CALLE');
  });

  it('genera resumen acumulativo del hilo y hace fallback seguro si el LLM falla', async () => {
    const mockLlmOk = {
      async classifyJson() {
        return JSON.stringify({
          weight_kg: 82,
          waist_reference: '4 cuartas',
          diet_intensity: 'ESTRICTO',
          work_routine: 'OFICINA',
          sleep_quality_score: 3,
          wakes_up_3am: true,
          afternoon_energy_score: 2,
          conversation_summary:
            'Eligió Nivel Estricto (peso 82 kg, 4 cuartas). Acordó 2 días de desayuno con huevos cremosos y palta; pendiente definir almuerzo mañana.',
        });
      },
    };

    const okPatch = await extractTurnMemoryUpdate(mockLlmOk, {
      profile: makeProfile(),
      userMessage: 'Peso 82 kg, trabajo en oficina, sí puedo hacer los huevos cremosos en el desayuno',
      assistantReply: '¡Genial! Dejamos cerrados tus 2 desayunos. Ahora pasemos al almuerzo.',
    });

    expect(okPatch.weight_kg).toBe(82);
    expect(okPatch.diet_intensity).toBe('ESTRICTO');
    expect(okPatch.work_routine).toBe('OFICINA');
    expect(okPatch.conversation_summary).toContain('huevos cremosos');

    // Si el LLM falla, no rompe y conserva lo extraído determinísticamente
    const mockLlmFail = {
      async classifyJson() {
        throw new Error('Timeout simulado');
      },
    };

    const fallbackPatch = await extractTurnMemoryUpdate(mockLlmFail, {
      profile: makeProfile(),
      userMessage: 'Hoy amanecí en 80 kg y voy con nivel moderado',
      assistantReply: 'Excelente progreso.',
    });

    expect(fallbackPatch.weight_kg).toBe(80);
    expect(fallbackPatch.diet_intensity).toBe('MODERADO');
  });
});
