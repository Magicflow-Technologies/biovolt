import { z } from 'zod';
import type {
  BiologicalProfileRecord,
  CookingMode,
  DietIntensity,
  LearningConceptId,
  ProfileMetricsAndMemoryPatch,
} from '../../db/types.js';
import type { JsonClassifierClient } from '../router/semanticRouter.js';
import {
  detectExplainedConceptsFromReply,
  mergeLearningChecklist,
} from './learningChecklist.js';

const learningConceptEnum = z.enum([
  'receta_suero',
  'grasas_reales_vs_malas',
  'cero_cena_y_caldo_7pm',
  'falsa_hambre_adiccion_carbos',
  'alimentos_falsamente_saludables',
  'logistica_almuerzo',
]);

const memoryExtractionSchema = z.object({
  weight_kg: z.number().gt(1).lt(350).nullable().optional(),
  waist_reference: z.string().trim().max(80).nullable().optional(),
  diet_intensity: z.enum(['ESTRICTO', 'MODERADO', 'LEVE']).nullable().optional(),
  work_routine: z.enum(['OFICINA', 'CALLE_OBRA', 'MIXTO']).nullable().optional(),
  cooking_mode: z.enum(['OLLA_FAMILIAR', 'COCINA_SEPARADA', 'MENU_CALLE']).nullable().optional(),
  sleep_quality_score: z.number().int().min(1).max(5).nullable().optional(),
  wakes_up_3am: z.boolean().nullable().optional(),
  afternoon_energy_score: z.number().int().min(1).max(5).nullable().optional(),
  conversation_summary: z.string().trim().max(750).nullable().optional(),
  newly_explained_concepts: z.array(learningConceptEnum).max(6).nullable().optional(),
});

const MEMORY_EXTRACTOR_SYSTEM_PROMPT = `Eres un extractor silencioso de memoria conversacional y métricas de seguimiento para un acompañante nutricional.
Recibes el resumen previo, el mensaje del usuario y la respuesta del asistente.
Devuelve EXCLUSIVAMENTE un JSON válido con este esquema:
{
  "weight_kg": number | null,
  "waist_reference": string | null,
  "diet_intensity": "ESTRICTO" | "MODERADO" | "LEVE" | null,
  "work_routine": "OFICINA" | "CALLE_OBRA" | "MIXTO" | null,
  "cooking_mode": "OLLA_FAMILIAR" | "COCINA_SEPARADA" | "MENU_CALLE" | null,
  "sleep_quality_score": 1..5 | null,
  "wakes_up_3am": boolean | null,
  "afternoon_energy_score": 1..5 | null,
  "conversation_summary": string,
  "newly_explained_concepts": ("receta_suero" | "grasas_reales_vs_malas" | "cero_cena_y_caldo_7pm" | "falsa_hambre_adiccion_carbos" | "alimentos_falsamente_saludables" | "logistica_almuerzo")[]
}

REGLAS ESTRICTAS:
1. Solo llena los campos de métricas si el USUARIO dio o confirmó ese dato en su mensaje actual (de lo contrario devuelve null).
2. waist_reference acepta medidas aproximadas como "4 cuartas", "4.5 palmas", "talla 34", "94 cm".
3. cooking_mode: usa "OLLA_FAMILIAR" si comparte cocina/olla en casa con su familia, "COCINA_SEPARADA" si vive solo o prepara sus comidas aparte, y "MENU_CALLE" si almuerza casi siempre menú en la calle/restaurante.
4. NUNCA incluyas diagnósticos médicos ni valores de laboratorio crudos en conversation_summary.
5. En conversation_summary redacta un resumen acumulativo conciso (máx. 450 caracteres) integrando lo anterior + lo nuevo: nivel elegido, modo de cocina, insumos pendientes, comidas de los próximos 2 días ya confirmadas (desayuno/almuerzo/cena) y exactamente en qué punto quedó el hilo para retomarlo mañana.
6. En newly_explained_concepts incluye SOLO los pilares que el ASISTENTE explicó realmente y con detalle práctico en assistant_reply de ESTE turno (NUNCA los incluyas si el asistente solo preguntó "¿quieres que te explique...?"):
   - "receta_suero": dio la receta/proporción exacta del suero casero (agua + sal sin refinar + limón).
   - "grasas_reales_vs_malas": distinguió grasas reales permitidas (manteca/palta/coco/oliva) de grasas malas (broaster/papas fritas/aceite vegetal/embutidos).
   - "cero_cena_y_caldo_7pm": explicó no cenar sólido desde Día 1 + caldo limpio antes de 7 pm.
   - "falsa_hambre_adiccion_carbos": explicó la falsa hambre/adicción a carbohidratos y tranquilidad sobre gastritis.
   - "alimentos_falsamente_saludables": explicó por qué salen avena/frutas/verduras/yogurt/pan integral en Fase 1.
   - "logistica_almuerzo": explicó la estrategia concreta de una sola olla o menú de calle.`;

/**
 * Extractor determinista de respaldo (0 tokens): captura peso, cintura aproximada y nivel
 * incluso si el clasificador JSON no devuelve esos campos o falla.
 */
export function extractDeterministicMetrics(userMessage: string): ProfileMetricsAndMemoryPatch {
  const patch: ProfileMetricsAndMemoryPatch = {};
  const text = userMessage.trim();

  // Peso aproximado (ej. "84 kg", "unos 78.5 kilos", "peso 92")
  const weightMatch =
    text.match(/\b(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:kg|kilos?|kilogramos?)\b/i) ??
    text.match(/\bpeso\s+(?:aprox\.?\s*|unos?\s*|como\s+)?(\d{2,3}(?:[.,]\d{1,2})?)\b/i);
  if (weightMatch?.[1]) {
    const num = Number(weightMatch[1].replace(',', '.'));
    if (Number.isFinite(num) && num >= 20 && num <= 300) {
      patch.weight_kg = Math.round(num * 100) / 100;
    }
  }

  // Referencia aproximada de cintura (cuartas, palmas, talla pantalón o cm)
  const waistHandMatch = text.match(/\b(\d+(?:[.,]\d)?\s*(?:cuartas?|palmas?|manos?))\b/i);
  const waistSizeMatch = text.match(/\b(talla\s+\d{2})\b/i);
  const waistCmMatch = text.match(/\bcintura[^\d]{0,15}(\d{2,3}\s*cm)\b/i);
  if (waistHandMatch?.[1]) {
    patch.waist_reference = waistHandMatch[1].trim();
  } else if (waistSizeMatch?.[1]) {
    patch.waist_reference = waistSizeMatch[1].trim();
  } else if (waistCmMatch?.[1]) {
    patch.waist_reference = waistCmMatch[1].trim();
  }

  // Nivel de dieta confirmado por el usuario
  const lower = text.toLowerCase();
  let intensity: DietIntensity | null = null;
  if (/\b(nivel\s+)?estrict[oa]\b/i.test(lower)) {
    intensity = 'ESTRICTO';
  } else if (/\b(nivel\s+)?moderad[oa]\b/i.test(lower)) {
    intensity = 'MODERADO';
  } else if (/\b(nivel\s+)?leve\b/i.test(lower)) {
    intensity = 'LEVE';
  }
  if (intensity) {
    patch.diet_intensity = intensity;
  }

  // Modo de cocina (olla familiar vs. cocina separada vs. menú calle)
  const normalizedLower = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let cookingMode: CookingMode | null = null;
  if (
    /\b(misma\s+olla|olla\s+familiar|compart[oi](?:mos)?\s+(?:la\s+)?cocina|cocina\s+compartida|comemos\s+en\s+familia|para\s+toda\s+la\s+familia|misma\s+cocina)\b/i.test(
      normalizedLower
    )
  ) {
    cookingMode = 'OLLA_FAMILIAR';
  } else if (
    /\b(cocin[oa]\s+aparte|cocina\s+separada|cocin[oa]\s+solo\s+para\s+mi|vivo\s+sol[oa]|por\s+separado|casas?\s+separadas?|me\s+cocino\s+sol[oa])\b/i.test(
      normalizedLower
    )
  ) {
    cookingMode = 'COCINA_SEPARADA';
  } else if (
    /\b(menu\s+(?:en\s+la\s+|de\s+)calle|como\s+en\s+la\s+calle|almuerzo\s+(?:menu|en\s+la\s+calle)|restaurante\s+todos\s+los\s+dias)\b/i.test(
      normalizedLower
    )
  ) {
    cookingMode = 'MENU_CALLE';
  }
  if (cookingMode) {
    patch.cooking_mode = cookingMode;
  }

  return patch;
}

export async function extractTurnMemoryUpdate(
  llmClient: JsonClassifierClient,
  input: {
    profile: BiologicalProfileRecord;
    userMessage: string;
    assistantReply: string;
  }
): Promise<ProfileMetricsAndMemoryPatch> {
  const deterministic = extractDeterministicMetrics(input.userMessage);
  const deterministicExplained = detectExplainedConceptsFromReply(input.assistantReply);

  const payload = JSON.stringify({
    previous_summary: input.profile.conversation_summary ?? '',
    current_metrics: {
      weight_kg: input.profile.weight_kg ?? null,
      waist_reference: input.profile.waist_reference ?? null,
      diet_intensity: input.profile.diet_intensity ?? null,
      work_routine: input.profile.work_routine ?? null,
      cooking_mode: input.profile.cooking_mode ?? null,
    },
    already_explained_concepts: Object.entries(input.profile.learning_checklist ?? {})
      .filter(([, entry]) => entry?.status === 'EXPLICADO')
      .map(([id]) => id),
    user_message: input.userMessage,
    assistant_reply: input.assistantReply,
  });

  try {
    const raw = await llmClient.classifyJson(MEMORY_EXTRACTOR_SYSTEM_PROMPT, payload);
    const parsed = memoryExtractionSchema.parse(JSON.parse(raw));
    const mergedConceptIds: LearningConceptId[] = Array.from(
      new Set([...(parsed.newly_explained_concepts ?? []), ...deterministicExplained])
    );
    const mergedChecklist = mergeLearningChecklist(
      input.profile.learning_checklist,
      mergedConceptIds
    );

    return {
      weight_kg: parsed.weight_kg ?? deterministic.weight_kg ?? undefined,
      waist_reference: parsed.waist_reference ?? deterministic.waist_reference ?? undefined,
      diet_intensity: parsed.diet_intensity ?? deterministic.diet_intensity ?? undefined,
      work_routine: parsed.work_routine ?? undefined,
      cooking_mode: parsed.cooking_mode ?? deterministic.cooking_mode ?? undefined,
      sleep_quality_score: parsed.sleep_quality_score ?? undefined,
      wakes_up_3am: parsed.wakes_up_3am ?? undefined,
      afternoon_energy_score: parsed.afternoon_energy_score ?? undefined,
      conversation_summary: parsed.conversation_summary ?? undefined,
      learning_checklist: mergedChecklist ?? undefined,
    };
  } catch {
    const fallbackChecklist = mergeLearningChecklist(
      input.profile.learning_checklist,
      deterministicExplained
    );
    return {
      ...deterministic,
      ...(fallbackChecklist ? { learning_checklist: fallbackChecklist } : {}),
    };
  }
}
