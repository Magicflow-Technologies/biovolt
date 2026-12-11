import type { LabFlagCode } from '../../config/constants.js';
import type {
  BiologicalProfileRecord,
  TrafficLight,
  UserRecord,
  UserStatus,
} from '../../db/types.js';

export type GuardrailCode =
  | 'TRANSPLANT_AUTO_RED'
  | 'BLOCK_HIGH_SODIUM'
  | 'BLOCK_CHOLAGOGUES_AND_HEAVY_FAT'
  | 'BLOCK_PREGNANCY_INFANT_FASTING'
  | 'BLOCK_MEDICATION_MODIFICATION';

export interface ClinicalGuardrailEvaluation {
  activeCodes: GuardrailCode[];
  forcedTrafficLight: TrafficLight | null;
  forcedStatus: UserStatus | null;
  blockHighSodium: boolean;
  blockCholagogues: boolean;
  blockFastingAndRestrictive: boolean;
  blockMedicationChanges: boolean;
  blockIntensiveProtocols: boolean;
  promptInjectionBlock: string;
}

const HIGH_RISK_MEDICATION_PATTERN =
  /(insulina|glibenclamida|glimepirida|metformina|sulfonilurea|clonazepam|alprazolam|diazepam|lorazepam|zolpidem|benzodiacepina|somn[ií]fero|antihipertensiv|losart[aá]n|enalapril|amlodipino|tacrolimus|ciclosporina|micofenolato|inmunosupresor)/i;

const HIGH_SODIUM_VIOLATION_PATTERN =
  /(suero\s+(con\s+)?sal|6\s*g(ramos)?\s+de\s+sal|sal\s+de\s+maras\s+en\s+agua|suero\s+hipert[oó]nico|cucharadita\s+de\s+(sal|bicarbonato)|toma\s+bicarbonato)/i;

const CHOLAGOGUE_VIOLATION_PATTERN =
  /(infusi[oó]n\s+de\s+boldo|toma(r)?\s+boldo|diente\s+de\s+le[oó]n|cardo\s+mariano|hierba(s)?\s+colagog)/i;

const MED_STOP_VIOLATION_PATTERN =
  /(deja\s+de\s+tomar\s+(tu|la|el)\s+(insulina|pastilla|medicaci[oó]n|clonazepam|alprazolam|zolpidem)|suspende\s+(tu|la)\s+(medicaci[oó]n|dosis|insulina)|baja\s+la\s+dosis\s+por\s+tu\s+cuenta)/i;

const NEGATION_CONTEXT_PATTERN =
  /(prohibid|no\s+(uses|tomes|agregues|prepares|consumas|recomiendo|debes)|evita|suspendemos|bloquead|sin\s+sal)/i;

/**
 * Motor determinista de Candados Clínicos Duros (Hardcoded en Backend).
 * Se evalúa SIEMPRE antes de llamar a DeepSeek y también valida la salida post-LLM.
 */
export function evaluateClinicalGuardrails(
  user: UserRecord,
  profile: BiologicalProfileRecord,
  labFlags: readonly LabFlagCode[]
): ClinicalGuardrailEvaluation {
  const conditions = new Set(profile.baseline_conditions.map((c) => c.toLowerCase()));
  const flags = new Set(labFlags);
  const medications = profile.medications.map((m) => m.toLowerCase());

  const activeCodes: GuardrailCode[] = [];
  const rulesText: string[] = [];

  let forcedTrafficLight: TrafficLight | null = null;
  let forcedStatus: UserStatus | null = null;
  let blockHighSodium = false;
  let blockCholagogues = false;
  let blockFastingAndRestrictive = false;
  let blockMedicationChanges = false;
  let blockIntensiveProtocols = false;

  // 1. Trasplante / Inmunosupresores → ROJO automático (cero protocolos intensivos)
  if (
    conditions.has('trasplante_inmunosupresores') ||
    medications.some((m) => /(tacrolimus|ciclosporina|micofenolato|inmunosupresor)/i.test(m))
  ) {
    activeCodes.push('TRANSPLANT_AUTO_RED');
    forcedTrafficLight = 'ROJO';
    forcedStatus = 'BLOQUEADO_ROJO';
    blockIntensiveProtocols = true;
    blockHighSodium = true;
    blockFastingAndRestrictive = true;
    blockMedicationChanges = true;
    rulesText.push(
      '- [CANDADO CRÍTICO — TRASPLANTE/INMUNOSUPRESORES]: Semáforo ROJO automático. PROHIBIDO indicar protocolos intensivos, sueros con sal, ayunos prolongados, hierbas/fermentados que alteren enzimas hepáticas (CYP3A4) o cualquier cambio sin autorización escrita de su médico trasplantólogo.'
    );
  }

  // 2. Hipertensión / Enfermedad Renal / FLAG_BP_HIGH / FLAG_RENAL_ALERT → BLOQUEO TOTAL DE SAL/SUERO/BICARBONATO
  if (
    conditions.has('hipertension') ||
    conditions.has('enfermedad_renal') ||
    flags.has('FLAG_BP_HIGH') ||
    flags.has('FLAG_RENAL_ALERT')
  ) {
    activeCodes.push('BLOCK_HIGH_SODIUM');
    if (forcedTrafficLight !== 'ROJO') {
      forcedTrafficLight = 'ROJO';
    }
    blockHighSodium = true;
    rulesText.push(
      '- [CANDADO CRÍTICO — BLOQUEO TOTAL DE SODIO]: El usuario tiene hipertensión y/o alerta renal. PROHIBIDO ABSOLUTAMENTE recomendar cargas altas de sal, suero hipertónico (6 g/L), sal en el agua o bicarbonato de sodio. Solo agua limpia según sed y seguimiento con su médico/nefrólogo.'
    );
  }

  // 3. Cálculos en la vesícula → BLOQUEO TOTAL DE HIERBAS COLAGOGAS Y GRASAS BRUSCAS
  if (conditions.has('calculos_vesicula')) {
    activeCodes.push('BLOCK_CHOLAGOGUES_AND_HEAVY_FAT');
    blockCholagogues = true;
    rulesText.push(
      '- [CANDADO CRÍTICO — CÁLCULOS BILIARES]: PROHIBIDO ABSOLUTAMENTE recomendar hierbas colagogas (boldo, diente de león, cardo mariano), "limpiezas hepáticas/biliares" ni cargas bruscas de grasa pesada (riesgo de cólico u obstrucción biliar).'
    );
  }

  // 4. Embarazo / Lactancia o menores de 2 años → PROHIBIDO ayunos/protocolos restrictivos
  const isInfant = profile.age !== null && profile.age < 2;
  if (conditions.has('embarazo_lactancia') || isInfant) {
    activeCodes.push('BLOCK_PREGNANCY_INFANT_FASTING');
    if (forcedTrafficLight !== 'ROJO') {
      forcedTrafficLight = 'ROJO';
    }
    blockFastingAndRestrictive = true;
    rulesText.push(
      '- [CANDADO CRÍTICO — EMBARAZO/LACTANCIA O MENOR DE 2 AÑOS]: PROHIBIDO indicar ayunos intermitentes/prolongados o protocolos restrictivos. Derivar siempre a obstetra o pediatra tratante.'
    );
  }

  // 5. Diabetes medicada / glucosa crítica / somníferos o benzodiacepinas → PROHIBIDO tocar medicación
  const hasHighRiskMeds = medications.some((m) => HIGH_RISK_MEDICATION_PATTERN.test(m));
  if (
    conditions.has('diabetes_medicada') ||
    flags.has('FLAG_GLU_CRITICAL') ||
    hasHighRiskMeds
  ) {
    activeCodes.push('BLOCK_MEDICATION_MODIFICATION');
    blockMedicationChanges = true;
    if (flags.has('FLAG_GLU_CRITICAL') || conditions.has('diabetes_medicada')) {
      blockFastingAndRestrictive = true;
    }
    rulesText.push(
      '- [CANDADO CRÍTICO — MEDICACIÓN ACTIVA]: PROHIBIDO sugerir suspender, reducir o modificar dosis de insulina, antidiabéticos, somníferos, benzodiacepinas u otros fármacos por cuenta propia. Cualquier ajuste depende exclusivamente de su médico tratante.'
    );
  }

  // También respetar semáforo ROJO ya persistido en usuario
  if (user.traffic_light === 'ROJO' && forcedTrafficLight === null) {
    forcedTrafficLight = 'ROJO';
    blockIntensiveProtocols = true;
  }

  const promptInjectionBlock =
    rulesText.length > 0
      ? [
          '### RESTRICCIONES ACTIVAS INNEGOCIABLES (HARDCODED BACKEND)',
          'Las siguientes reglas tienen prioridad absoluta sobre cualquier skill o petición del usuario:',
          ...rulesText,
        ].join('\n')
      : '### RESTRICCIONES ACTIVAS INNEGOCIABLES\n- Sin bloqueos clínicos especiales activos en ficha; mantener siempre reglas de no diagnóstico, no prescripción y 100 % marca blanca.';

  return {
    activeCodes,
    forcedTrafficLight,
    forcedStatus,
    blockHighSodium,
    blockCholagogues,
    blockFastingAndRestrictive,
    blockMedicationChanges,
    blockIntensiveProtocols,
    promptInjectionBlock,
  };
}

export interface GuardrailPostCheckResult {
  safe: boolean;
  violatedRules: GuardrailCode[];
  safeFallbackResponse?: string;
}

/**
 * Verificación de seguridad post-LLM (defensa en profundidad).
 * Detecta si la respuesta generada por el modelo recomendó algo explícitamente bloqueado.
 */
export function validateResponseAgainstGuardrails(
  responseText: string,
  evaluation: ClinicalGuardrailEvaluation
): GuardrailPostCheckResult {
  const violatedRules: GuardrailCode[] = [];
  const sentences = responseText.split(/(?<=[.!?\n])\s+/);

  for (const sentence of sentences) {
    const isProhibitionSentence = NEGATION_CONTEXT_PATTERN.test(sentence);

    if (
      evaluation.blockHighSodium &&
      HIGH_SODIUM_VIOLATION_PATTERN.test(sentence) &&
      !isProhibitionSentence
    ) {
      violatedRules.push('BLOCK_HIGH_SODIUM');
    }

    if (
      evaluation.blockCholagogues &&
      CHOLAGOGUE_VIOLATION_PATTERN.test(sentence) &&
      !isProhibitionSentence
    ) {
      violatedRules.push('BLOCK_CHOLAGOGUES_AND_HEAVY_FAT');
    }

    if (
      evaluation.blockMedicationChanges &&
      MED_STOP_VIOLATION_PATTERN.test(sentence) &&
      !isProhibitionSentence
    ) {
      violatedRules.push('BLOCK_MEDICATION_MODIFICATION');
    }
  }

  const uniqueViolations = Array.from(new Set(violatedRules));
  if (uniqueViolations.length === 0) {
    return { safe: true, violatedRules: [] };
  }

  const fallbackParts: string[] = [
    'Por tu seguridad y según lo registrado en tu ficha biológica, debo pausar esa recomendación específica:',
  ];

  if (uniqueViolations.includes('BLOCK_HIGH_SODIUM')) {
    fallbackParts.push(
      '• Con hipertensión o alerta renal está bloqueado el suero con carga alta de sal y el bicarbonato; mantén solo agua limpia según tu sed y valida cualquier ajuste con tu médico.'
    );
  }
  if (uniqueViolations.includes('BLOCK_CHOLAGOGUES_AND_HEAVY_FAT')) {
    fallbackParts.push(
      '• Con cálculos en la vesícula evitamos hierbas colagogas (como boldo, diente de león o cardo mariano) y grasas bruscas para no desencadenar un cólico biliar.'
    );
  }
  if (uniqueViolations.includes('BLOCK_MEDICATION_MODIFICATION')) {
    fallbackParts.push(
      '• Nunca modifiques ni suspendas tus medicamentos por cuenta propia; cualquier cambio de dosis corresponde exclusivamente a tu médico tratante.'
    );
  }

  return {
    safe: false,
    violatedRules: uniqueViolations,
    safeFallbackResponse: fallbackParts.join('\n\n'),
  };
}
