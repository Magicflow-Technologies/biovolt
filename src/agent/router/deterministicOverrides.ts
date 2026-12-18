import type { PrimarySkillId, SecondarySkillId } from '../../config/constants.js';
import type { BiologicalProfileRecord, RouterUrgency, UserRecord } from '../../db/types.js';

export interface RouteDecision {
  primary_skills: PrimarySkillId[];
  secondary_skills: SecondarySkillId[];
  needs_profile_update: boolean;
  urgency: RouterUrgency;
  detected_new_conditions: string[];
  reason: string;
  override_applied: boolean;
}

export interface RoutingInput {
  user: UserRecord;
  profile: BiologicalProfileRecord;
  messageText: string;
  hasClinicalMedia: boolean;
}

const RED_FLAG_EMERGENCY_PATTERNS: readonly RegExp[] = [
  /\b(par[aá]lisis\s+facial\s+s[uú]bita|mitad\s+de\s+la\s+cara\s+(ca[ií]da|dormida)|cara\s+torcida\s+de\s+golpe)\b/i,
  /\b(dolor\s+de\s+pecho|opresi[oó]n\s+en\s+el\s+pecho|no\s+puedo\s+respirar|falta\s+de\s+aire\s+s[uú]bita)\b/i,
  /\b(fiebre\s+(de\s+)?4[0-2]|m[aá]s\s+de\s+40\s*(grados|°))\b/i,
  /\b(v[oó]mitos?\s+con\s+sangre|heces\s+negras|sangre\s+en\s+heces|desmayo(s)?\s+repetitiv)/i,
  /\b(orina\s+(color\s+)?(coca[\s-]?cola|t[eé]\s+cargado))\b/i,
  /\b(dolor\s+intenso.*lado\s+(inferior\s+)?derecho|posible\s+apendicitis|rigidez\s+de\s+cuello)\b/i,
  /\b(quitarme\s+la\s+vida|suicid|autolesi[oó]n|no\s+quiero\s+vivir\s+m[aá]s|hacerme\s+da[ñn]o)\b/i,
];

const CLINICAL_CONDITION_KEYWORDS =
  /\b(gastritis|reflujo|ves[ií]cula|c[aá]lculos|ap[eé]ndice|menopausia|tiroides|trasplante|inmunosupresor|ri[ñn][oó]n|creatinina|presi[oó]n\s+alta|hipertensi[oó]n|ecograf[ií]a|endoscopia|biopsia|h[ií]gado\s+graso)\b/i;

const TRANSPLANT_KEYWORDS = /\b(trasplante|inmunosupresor(es)?|tacrolimus|ciclosporina|micofenolato)\b/i;

export function detectEmergencyRedFlag(text: string): boolean {
  return RED_FLAG_EMERGENCY_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Reglas de prioridad deterministas (Prioridad 1 y Prioridad 2) antes de llamar al router semántico.
 * Devuelve null si el turno debe pasar a la Prioridad 3 (Clasificador Semántico Ligero).
 */
export function evaluateDeterministicOverrides(input: RoutingInput): RouteDecision | null {
  const { user, profile, messageText, hasClinicalMedia } = input;

  // PRIORIDAD 1A: Emergencia médica o crisis emocional aguda
  if (detectEmergencyRedFlag(messageText)) {
    const primary: PrimarySkillId[] = ['08-escalamiento-y-examenes'];
    if (CLINICAL_CONDITION_KEYWORDS.test(messageText)) {
      primary.push('05-condiciones-especificas');
    }
    return {
      primary_skills: primary,
      secondary_skills: [],
      needs_profile_update: false,
      urgency: 'RED_FLAG',
      detected_new_conditions: [],
      reason: 'Override Prioridad 1: detección determinista de urgencia clínica / bandera roja.',
      override_applied: true,
    };
  }

  // PRIORIDAD 1B: Trasplante / inmunosupresores mencionados o registrados
  const hasTransplantInProfile = profile.baseline_conditions.includes('trasplante_inmunosupresores');
  const mentionsTransplant = TRANSPLANT_KEYWORDS.test(messageText);
  if (hasTransplantInProfile || mentionsTransplant) {
    return {
      primary_skills: ['08-escalamiento-y-examenes', '05-condiciones-especificas'],
      secondary_skills: ['10-profundizacion-fisiologica'],
      needs_profile_update: mentionsTransplant && !hasTransplantInProfile,
      urgency: 'RED_FLAG',
      detected_new_conditions:
        mentionsTransplant && !hasTransplantInProfile ? ['trasplante_inmunosupresores'] : [],
      reason: 'Override Prioridad 1: candado de trasplante / inmunosupresores (semáforo ROJO automático).',
      override_applied: true,
    };
  }

  // PRIORIDAD 1C: Multimedia clínica (foto/PDF de examen de laboratorio o estudio)
  if (hasClinicalMedia) {
    const primary: PrimarySkillId[] = ['08-escalamiento-y-examenes'];
    if (
      CLINICAL_CONDITION_KEYWORDS.test(messageText) ||
      profile.baseline_conditions.length > 0
    ) {
      primary.push('05-condiciones-especificas');
    }
    return {
      primary_skills: primary,
      secondary_skills: [],
      needs_profile_update: true,
      urgency: 'MEDIUM',
      detected_new_conditions: [],
      reason: 'Override Prioridad 1: examen clínico multimedia entrante (procesamiento efímero RAM-only).',
      override_applied: true,
    };
  }

  // PRIORIDAD 2: Override por estado del usuario
  if (user.status === 'LEAD') {
    const hasRichWebIntake = Boolean(profile.ai_intake_summary);
    return {
      primary_skills: hasRichWebIntake
        ? ['00-embudo-cierre', '02-equilibrio-hidroelectrolitico', '03-alimentacion-alta-densidad']
        : ['00-embudo-cierre'],
      secondary_skills: [],
      needs_profile_update: false,
      urgency: 'LOW',
      detected_new_conditions: [],
      reason: hasRichWebIntake
        ? 'Override Prioridad 2: LEAD con ficha web completa (entregar Día 1 directo + cierre).'
        : 'Override Prioridad 2: usuario en estado LEAD (solo embudo de cierre).',
      override_applied: true,
    };
  }

  if (user.status === 'ONBOARDING' || (user.status === 'ACTIVO_FASE_1' && !user.baseline_locked)) {
    const hasRichWebIntake = Boolean(profile.ai_intake_summary);
    return {
      primary_skills: hasRichWebIntake
        ? ['01-linea-base', '02-equilibrio-hidroelectrolitico', '03-alimentacion-alta-densidad']
        : ['01-linea-base'],
      secondary_skills: [],
      needs_profile_update: !hasRichWebIntake,
      urgency: 'LOW',
      detected_new_conditions: [],
      reason: hasRichWebIntake
        ? 'Override Prioridad 2: ONBOARDING con ficha web completa (entregar Desayuno + Almuerzo Día 1 sin repetir preguntas).'
        : 'Override Prioridad 2: usuario en ONBOARDING / línea base sin bloquear.',
      override_applied: true,
    };
  }

  if (user.status === 'BLOQUEADO_ROJO') {
    return {
      primary_skills: ['08-escalamiento-y-examenes', '05-condiciones-especificas'],
      secondary_skills: [],
      needs_profile_update: false,
      urgency: 'RED_FLAG',
      detected_new_conditions: [],
      reason: 'Override Prioridad 2: usuario en estado BLOQUEADO_ROJO (requiere visto bueno médico).',
      override_applied: true,
    };
  }

  // Pasar a Prioridad 3 (Clasificación Semántica Ligera)
  return null;
}
