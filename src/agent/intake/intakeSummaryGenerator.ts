import type {
  AvailableCookingTime,
  BaseStaplesStatus,
  BreakfastHabit,
  CookingMode,
  DailyWaterIntake,
  PeruRegion,
  PreferredCookingFat,
  PriorDietExperience,
  TrafficLight,
  WorkRoutine,
} from '../../db/types.js';
import type { JsonClassifierClient } from '../router/semanticRouter.js';

export interface IntakeProfileInput {
  fullName: string;
  age: number;
  birthDate?: string | null;
  sex: 'M' | 'F' | 'OTRO';
  country: string;
  regionPeru: PeruRegion | null;
  weightKg?: number | null;
  heightCm?: number | null;
  bmi?: number | null;
  primaryGoal: string;
  workRoutine?: WorkRoutine | null;
  cookingMode?: CookingMode | null;
  availableCookingTime?: AvailableCookingTime | null;
  breakfastHabit?: BreakfastHabit | null;
  dailyWaterIntake?: DailyWaterIntake | null;
  mealsPerDay?: number | null;
  mealSchedule?: string | null;
  priorDietExperience?: PriorDietExperience | null;
  preferredCookingFat?: PreferredCookingFat | null;
  baseStaplesStatus?: BaseStaplesStatus | null;
  conditions: string[];
  otherConditionsText?: string | null;
  medications: string[];
  trafficLight: TrafficLight;
}

export function calculateAgeFromBirthDate(birthDateIso: string, now = new Date()): number | null {
  const match = birthDateIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;

  let age = now.getUTCFullYear() - year;
  const currentMonth = now.getUTCMonth() + 1;
  const currentDay = now.getUTCDate();
  if (currentMonth < month || (currentMonth === month && currentDay < day)) {
    age -= 1;
  }
  return age >= 0 && age <= 120 ? age : null;
}

export function calculateBmi(weightKg?: number | null, heightCm?: number | null): number | null {
  if (!weightKg || !heightCm || weightKg <= 0 || heightCm <= 0) return null;
  const meters = heightCm / 100;
  const bmi = weightKg / (meters * meters);
  if (!Number.isFinite(bmi) || bmi < 8 || bmi > 90) return null;
  return Math.round(bmi * 10) / 10;
}

export function classifyBmiLabel(bmi: number | null): string {
  if (bmi === null) return 'No calculado';
  if (bmi < 18.5) return `${bmi} (bajo peso — priorizar densidad nutricional, NO bajar peso)`;
  if (bmi < 25) return `${bmi} (peso normal — foco en desinflamación, energía y composición)`;
  if (bmi < 30) return `${bmi} (sobrepeso — Fase 1 Estricta prioritaria)`;
  return `${bmi} (obesidad — bajar grasa visceral y desinflamar con Fase 1 Estricta es prioridad absoluta)`;
}

/**
 * Candado de seguridad sobre el campo abierto "Otros":
 * detecta condiciones de Semáforo ROJO escritas libremente aunque el usuario no marcó la casilla.
 */
export function detectRedFlagInFreeText(otherConditionsText?: string | null): boolean {
  if (!otherConditionsText || !otherConditionsText.trim()) return false;
  const normalized = otherConditionsText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const redPatterns = [
    /\b(trasplante|inmunosupresor)/i,
    /\b(dialisis|hemodialisis|insuficiencia\s+renal|enfermedad\s+renal|falla\s+renal)/i,
    /\b(embarazad[ao]|gestando|gestacion|lactando|lactancia|dando\s+de\s+lactar)/i,
    /\b(diabetes\s+tipo\s*1|insulino\s*dependiente|uso\s+insulina|inyecto\s+insulina)/i,
    /\b(hipertension\s+severa|presion\s+muy\s+alta|crisis\s+hipertensiva)/i,
  ];
  return redPatterns.some((re) => re.test(normalized));
}

/**
 * Normaliza menciones frecuentes escritas en el campo abierto "Otros" a etiquetas limpias.
 */
export function extractExtraConditionsFromFreeText(otherConditionsText?: string | null): string[] {
  if (!otherConditionsText || !otherConditionsText.trim()) return [];
  const normalized = otherConditionsText
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const found: string[] = [];
  if (/triglicerid|colesterol|dislipidemia/.test(normalized)) {
    found.push('trigliceridos_colesterol_altos');
  }
  if (/resistencia\s+a\s+la\s+insulina|prediabetes|glucosa\s+alta/.test(normalized)) {
    found.push('resistencia_insulina');
  }
  if (/higado\s+graso|esteatosis/.test(normalized)) {
    found.push('higado_graso');
  }
  if (/gastritis|acidez|ulcera/.test(normalized)) {
    found.push('gastritis');
  }
  if (/reflujo/.test(normalized)) {
    found.push('reflujo');
  }
  if (/ovario\s+poliquist|sop\b/.test(normalized)) {
    found.push('ovario_poliquistico');
  }
  if (/tiroides|hipotiroid|hipertiroid/.test(normalized)) {
    found.push('tiroides_en_tratamiento');
  }
  if (/acido\s+urico|gota/.test(normalized)) {
    found.push('acido_urico_alto');
  }
  return Array.from(new Set(found));
}

export function buildDeterministicIntakeSummary(input: IntakeProfileInput): string {
  const bmi = input.bmi ?? calculateBmi(input.weightKg, input.heightCm);
  const targetPhase =
    input.trafficLight === 'ROJO'
      ? 'BLOQUEADO_ROJO (requiere visto bueno médico)'
      : input.priorDietExperience === 'MAS_DE_1_MES_FASE_2'
        ? 'FASE_2 (ya lleva +1 mes siguiendo alimentación baja en harinas/azúcar)'
        : 'FASE_1_ESTRICTA (arranque estricto directo desde Día 1)';

  const bodyPart =
    input.weightKg && input.heightCm
      ? `${input.heightCm} cm / ${input.weightKg} kg (IMC ${classifyBmiLabel(bmi)})`
      : input.weightKg
        ? `${input.weightKg} kg`
        : 'Sin talla/peso registrados';

  const logisticsParts: string[] = [];
  if (input.workRoutine) logisticsParts.push(`Trabajo: ${input.workRoutine}`);
  if (input.availableCookingTime) logisticsParts.push(`Tiempo cocina: ${input.availableCookingTime}`);
  if (input.breakfastHabit) logisticsParts.push(`Desayuno: ${input.breakfastHabit}`);
  if (input.cookingMode) logisticsParts.push(`Almuerzo: ${input.cookingMode}`);
  if (input.dailyWaterIntake) logisticsParts.push(`Agua: ${input.dailyWaterIntake}`);
  if (input.mealsPerDay) logisticsParts.push(`Comidas/día: ${input.mealsPerDay}`);
  if (input.mealSchedule) logisticsParts.push(`Horarios: ${input.mealSchedule}`);
  const fatLabelMap: Record<PreferredCookingFat, string> = {
    MANTECA_CERDO: 'Manteca natural de cerdo (Base #1)',
    ACEITE_COCO: 'Aceite de coco virgen',
    ACEITE_OLIVA: 'Aceite de oliva extra virgen',
    MANTEQUILLA_REAL: 'Mantequilla real de vaca',
  };
  const chosenFat = fatLabelMap[input.preferredCookingFat ?? 'MANTECA_CERDO'];
  logisticsParts.push(`Grasa elegida: ${chosenFat}`);
  if (input.baseStaplesStatus === 'POR_CONSEGUIR') {
    logisticsParts.push('Kit base (grasa natural, sal rosada, limón, palta): AÚN POR CONSEGUIR');
  } else {
    logisticsParts.push('Kit base: Disponible/fácil de conseguir');
  }

  const condList = [
    ...input.conditions,
    ...(input.otherConditionsText?.trim() ? [`Otros: ${input.otherConditionsText.trim()}`] : []),
  ];

  const streetWarning =
    input.cookingMode === 'MENU_CALLE' || input.breakfastHabit === 'EN_CALLE'
      ? 'ESTRATEGIA CLAVE: Tiene pocas opciones limpias al almuerzo -> indicar DESAYUNO FUERTE desde el Día 1 para llegar sin hambre desesperada al mediodía y evitar platos trampa (cremas/harinas/arroz).'
      : 'ESTRATEGIA CLAVE: Dar 1 sola orden concreta de Desayuno fuerte + 1 sola orden concreta de Almuerzo desde el primer mensaje (sin listar 3 opciones).';

  return [
    `FASE INICIAL ASIGNADA: ${targetPhase}.`,
    `PERFIL FÍSICO: ${input.age} años, ${input.sex}, ${input.country}${input.regionPeru ? ` (${input.regionPeru})` : ''}, ${bodyPart}. Meta: ${input.primaryGoal}.`,
    `LOGÍSTICA REAL: ${logisticsParts.length > 0 ? logisticsParts.join(' · ') : 'No especificada'}.`,
    `CONDICIONES/CANDADOS: ${condList.length > 0 ? condList.join(', ') : 'Ninguna'} | Meds: ${input.medications.length > 0 ? input.medications.join(', ') : 'Ninguno'} | Semáforo: ${input.trafficLight}.`,
    streetWarning,
  ].join(' ');
}

const INTAKE_SUMMARY_PROMPT = `Eres el analista interno de BioVolt. Recibes la ficha web completa de un nuevo usuario y debes generar un JSON con un único campo "summary" (texto plano de máximo 650 caracteres, directo y operativo para el instructor de WhatsApp).
Incluye en "summary":
1) Fase asignada: FASE_1_ESTRICTA por defecto (para bajar grasa/desinflamar/triglicéridos/ansiedad/insomnio/celulitis) o FASE_2 si ya lleva +1 mes cumpliendo bien; o BLOQUEADO_ROJO si semáforo es ROJO.
2) Lectura física directa (talla, peso, IMC y prioridad principal).
3) Logística exacta de desayuno, almuerzo (olla familiar/táper/menú calle), hidratación y horarios (PROHIBIDO sugerir "2–3 litros de agua sola"; en BioVolt la hidratación es Suero Base casero según sed, salvo candado HTA/renal).
4) Candados obligatorios según condiciones y campo "otros".
5) Estrategia directa del Día 1: 1 desayuno concreto bien servido + 1 almuerzo concreto adaptado a su logística, usando SIEMPRE su grasa elegida (por defecto manteca natural de cerdo; alternativas: aceite de coco, oliva o mantequilla real) y el kit base (sal rosada, limón y palta/aguacate, respetando candados clínicos).
Devuelve EXCLUSIVAMENTE JSON: {"summary": "..."}`;

export async function generateIntakeSummary(
  input: IntakeProfileInput,
  llmClient?: JsonClassifierClient
): Promise<string> {
  const deterministic = buildDeterministicIntakeSummary(input);
  if (!llmClient) {
    return deterministic;
  }

  try {
    const raw = await llmClient.classifyJson(INTAKE_SUMMARY_PROMPT, JSON.stringify(input));
    const parsed = JSON.parse(raw) as { summary?: unknown };
    if (typeof parsed.summary === 'string' && parsed.summary.trim().length >= 40) {
      return parsed.summary.trim().slice(0, 900);
    }
    return deterministic;
  } catch {
    return deterministic;
  }
}
