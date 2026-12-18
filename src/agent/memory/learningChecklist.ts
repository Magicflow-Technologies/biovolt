import type { LabFlagCode } from '../../config/constants.js';
import type {
  LearningChecklistMap,
  LearningConceptEntry,
  LearningConceptId,
  LearningConceptStatus,
  TrafficLight,
} from '../../db/types.js';

export interface LearningConceptDefinition {
  id: LearningConceptId;
  shortLabel: string;
  promptDescription: string;
}

export const LEARNING_CONCEPTS: readonly LearningConceptDefinition[] = [
  {
    id: 'receta_suero',
    shortLabel: 'Suero',
    promptDescription:
      'Preparación exacta del Suero Base casero (1 L agua + ½ cdta días 1–2 → 1 cdta sal rosada + limón [sin limón en gastritis] + salero de bolsillo)',
  },
  {
    id: 'grasas_reales_vs_malas',
    shortLabel: 'Grasas',
    promptDescription:
      'Kit Base de grasas reales (manteca de cerdo, palta, aceite coco/oliva/mantequilla real) vs. grasas inflamatorias (broaster, papas fritas, aceite vegetal, embutidos)',
  },
  {
    id: 'cero_cena_y_caldo_7pm',
    shortLabel: 'Cero cena',
    promptDescription:
      'Regla de Cero Cena sólida desde el Día 1 + caldo limpio antes de 7 p. m. + único rescate limpio antes de 7 p. m. si faltó grasa',
  },
  {
    id: 'falsa_hambre_adiccion_carbos',
    shortLabel: 'Falsa hambre',
    promptDescription:
      'Síntomas de adaptación días 2–5, adicción mental a carbohidratos, cómo cortar la falsa hambre y por qué sentir hambre no da gastritis',
  },
  {
    id: 'alimentos_falsamente_saludables',
    shortLabel: 'Mitos "fit"',
    promptDescription:
      'Por qué salen avena/Quaker, pan integral, frutas, verduras y yogurt en Fase 1 (y que esta etapa no es para siempre)',
  },
  {
    id: 'logistica_almuerzo',
    shortLabel: 'Logística',
    promptDescription:
      'Estrategia práctica de almuerzo según su modalidad (Una sola olla en casa o desayuno fuerte + doble caldo/huevos en menú de calle)',
  },
] as const;

export const LEARNING_CONCEPT_IDS: readonly LearningConceptId[] = LEARNING_CONCEPTS.map((c) => c.id);

export interface ResolvedLearningConceptItem {
  id: LearningConceptId;
  shortLabel: string;
  status: LearningConceptStatus;
  explainedAt: string | null;
}

export interface LearningProgressSummary {
  explainedCount: number;
  applicableCount: number;
  pendingIds: LearningConceptId[];
  explainedIds: LearningConceptId[];
  items: ResolvedLearningConceptItem[];
}

function hasSodiumLock(
  baselineConditions: readonly string[],
  labFlags: readonly (LabFlagCode | string)[],
  trafficLight: TrafficLight
): boolean {
  if (trafficLight === 'ROJO') return true;
  const conds = new Set(baselineConditions.map((c) => c.toLowerCase()));
  if (conds.has('hipertension') || conds.has('enfermedad_renal') || conds.has('trasplante_inmunosupresores')) {
    return true;
  }
  const flags = new Set(labFlags);
  return flags.has('FLAG_BP_HIGH') || flags.has('FLAG_RENAL_ALERT');
}

function normalizeEntry(raw: unknown): LearningConceptEntry | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    if (raw === 'EXPLICADO' || raw === 'NO_APLICA' || raw === 'PENDIENTE') {
      return { status: raw };
    }
    return null;
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const st = obj.status;
    if (st === 'EXPLICADO' || st === 'NO_APLICA' || st === 'PENDIENTE') {
      return {
        status: st,
        explained_at: typeof obj.explained_at === 'string' ? obj.explained_at : null,
      };
    }
  }
  return null;
}

export function resolveEffectiveChecklist(input: {
  rawChecklist?: LearningChecklistMap | null;
  baselineConditions?: readonly string[];
  labFlags?: readonly (LabFlagCode | string)[];
  trafficLight?: TrafficLight;
}): LearningProgressSummary {
  const raw = input.rawChecklist ?? {};
  const sodiumLocked = hasSodiumLock(
    input.baselineConditions ?? [],
    input.labFlags ?? [],
    input.trafficLight ?? 'VERDE'
  );

  const items: ResolvedLearningConceptItem[] = [];
  const pendingIds: LearningConceptId[] = [];
  const explainedIds: LearningConceptId[] = [];
  let applicableCount = 0;

  for (const def of LEARNING_CONCEPTS) {
    const stored = normalizeEntry(raw[def.id]);
    let status: LearningConceptStatus = stored?.status ?? 'PENDIENTE';
    if (def.id === 'receta_suero' && sodiumLocked) {
      status = 'NO_APLICA';
    }

    if (status !== 'NO_APLICA') {
      applicableCount += 1;
    }
    if (status === 'EXPLICADO') {
      explainedIds.push(def.id);
    } else if (status === 'PENDIENTE') {
      pendingIds.push(def.id);
    }

    items.push({
      id: def.id,
      shortLabel: def.shortLabel,
      status,
      explainedAt: stored?.explained_at ?? null,
    });
  }

  return {
    explainedCount: explainedIds.length,
    applicableCount,
    pendingIds,
    explainedIds,
    items,
  };
}

export function mergeLearningChecklist(
  current: LearningChecklistMap | null | undefined,
  newlyExplainedIds: readonly LearningConceptId[],
  nowIso = new Date().toISOString()
): LearningChecklistMap | null {
  if (!newlyExplainedIds || newlyExplainedIds.length === 0) {
    return null;
  }

  const next: LearningChecklistMap = { ...(current ?? {}) };
  let changed = false;

  for (const id of newlyExplainedIds) {
    const existing = normalizeEntry(next[id]);
    if (existing?.status === 'EXPLICADO') {
      continue;
    }
    next[id] = {
      status: 'EXPLICADO',
      explained_at: nowIso,
    };
    changed = true;
  }

  return changed ? next : null;
}

/**
 * Detector determinista (0 tokens) sobre la respuesta del asistente:
 * marca un concepto como EXPLICADO únicamente si el asistente realmente dio
 * la explicación práctica en este turno (NO si solo hizo una pregunta ofreciendo explicarlo).
 */
export function detectExplainedConceptsFromReply(assistantReply: string): LearningConceptId[] {
  const normalized = assistantReply
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const found: LearningConceptId[] = [];

  // 1. Receta del suero: requiere mención explícita de proporción/preparación (no solo la palabra "suero")
  if (
    /suero/.test(normalized) &&
    /(1\s*l\b|1\s*litro|un\s*litro|medio\s*litro|500\s*ml)/.test(normalized) &&
    /(cdta|cucharadita|3\s*g|5\s*g|6\s*g|sal\s+rosada|sal\s+sin\s+refinar|sal\s+marina|sal\s+de\s+maras)/.test(
      normalized
    )
  ) {
    found.push('receta_suero');
  }

  // 2. Grasas reales vs grasas malas
  if (
    /(manteca\s+(?:natural\s+)?de\s+cerdo|aceite\s+de\s+coco|aceite\s+de\s+oliva|mantequilla\s+real|palta|aguacate)/.test(
      normalized
    ) &&
    /(broaster|papas\s+fritas|aceite\s+vegetal|aceites?\s+vegetales|margarina|embutidos|chorizo|hamburguesa)/.test(
      normalized
    )
  ) {
    found.push('grasas_reales_vs_malas');
  }

  // 3. Cero cena sólida + caldo antes de 7 pm
  if (
    /(no\s+se\s+cena|no\s+cenas|cero\s+cena|sin\s+cena|dejar\s+de\s+cenar)/.test(normalized) &&
    /(caldo\s+de\s+huesos|caldo\s+limpio|caldito|sopita\s+de\s+pollo|7:00|7\s*p\.?\s*m)/.test(
      normalized
    )
  ) {
    found.push('cero_cena_y_caldo_7pm');
  }

  // 4. Falsa hambre / adicción a carbohidratos
  if (
    /(falsa\s+hambre|adiccion\s+a\s+(?:los\s+)?carbohidratos|cerebro.*carbohidratos)/.test(
      normalized
    ) &&
    /(resiste|pasajero|gastritis|suero|dias)/.test(normalized)
  ) {
    found.push('falsa_hambre_adiccion_carbos');
  }

  // 5. Alimentos "falsamente saludables" (por qué salen avena/frutas/verduras/yogurt)
  if (
    /(avena|quaker|frutas|verduras|yogurt|yogur|pan\s+integral|cereales)/.test(normalized) &&
    /(fructosa|fermenta|antinutrientes|oxalatos|lectinas|almidon|dispara\s+(?:la\s+)?insulina|sube\s+la\s+glucosa|lactosa|caseina)/.test(
      normalized
    )
  ) {
    found.push('alimentos_falsamente_saludables');
  }

  // 6. Logística real de almuerzo (una sola olla / menú de calle)
  if (
    /(una\s+sola\s+olla|olla\s+familiar|sirves\s+tu\s+plato\s+sin\s+arroz|doble\s+(?:sopa|caldo)|menu\s+en\s+(?:la\s+)?calle|3\s+huevos\s+duros)/.test(
      normalized
    )
  ) {
    found.push('logistica_almuerzo');
  }

  return found;
}

export function formatChecklistForPrompt(summary: LearningProgressSummary): string {
  const explainedLabels = summary.items
    .filter((i) => i.status === 'EXPLICADO')
    .map((i) => `${i.id} (${i.shortLabel})`);
  const pendingDefs = summary.items
    .filter((i) => i.status === 'PENDIENTE')
    .map((i) => {
      const def = LEARNING_CONCEPTS.find((d) => d.id === i.id)!;
      return `${i.id}: ${def.promptDescription}`;
    });
  const naLabels = summary.items
    .filter((i) => i.status === 'NO_APLICA')
    .map((i) => i.id);

  const lines: string[] = [
    `Progreso educativo: ${summary.explainedCount}/${summary.applicableCount} pilares dominados.`,
    `- ✅ YA EXPLICADOS (NO repitas el discurso ni la receta completa; solo menciónalos breve si hace falta): ${
      explainedLabels.length > 0 ? explainedLabels.join(', ') : 'Ninguno todavía'
    }`,
  ];

  if (naLabels.length > 0) {
    lines.push(`- 🚫 NO APLICA por candado médico (PROHIBIDO ofrecer/explicar): ${naLabels.join(', ')}`);
  }

  if (pendingDefs.length > 0) {
    lines.push('- ⏳ PENDIENTES DE EXPLICAR:');
    for (const p of pendingDefs) {
      lines.push(`  • ${p}`);
    }
    lines.push(
      'REGLA DE USO DEL CHECKLIST: Si un pilar clave sigue PENDIENTE (prioridad #1: receta_suero si aplica), al final de tu respuesta puedes hacer UNA sola micro-pregunta corta ofreciendo explicarlo cuando encaje natural (ej. "¿Quieres que te enseñe en 2 pasos cómo preparar el suero casero?"). NUNCA ofrezcas más de 1 pilar por turno ni insistas repetitivamente si el usuario pregunta otra cosa. Apenas el usuario diga que sí o pida la explicación, dásela clara y completa.'
    );
  } else {
    lines.push(
      'REGLA DE USO DEL CHECKLIST: El usuario ya conoce todos los pilares aplicables de Fase 1; no repitas explicaciones básicas salvo que él vuelva a preguntar.'
    );
  }

  return lines.join('\n');
}
