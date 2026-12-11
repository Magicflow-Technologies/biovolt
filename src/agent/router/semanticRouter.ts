import { z } from 'zod';
import {
  MAX_PRIMARY_SKILLS_PER_TURN,
  MAX_SECONDARY_SKILLS_PER_TURN,
  PRIMARY_SKILL_IDS,
  SECONDARY_SKILL_IDS,
  SECONDARY_SKILL_PARENTS,
  type PrimarySkillId,
  type SecondarySkillId,
} from '../../config/constants.js';
import type { BiologicalProfileRecord, UserRecord } from '../../db/types.js';
import {
  evaluateDeterministicOverrides,
  type RouteDecision,
  type RoutingInput,
} from './deterministicOverrides.js';

export interface JsonClassifierClient {
  classifyJson(systemPrompt: string, userPayload: string): Promise<string>;
}

const routerResponseSchema = z.object({
  primary_skills: z.array(z.enum(PRIMARY_SKILL_IDS)).default([]),
  secondary_skills: z.array(z.enum(SECONDARY_SKILL_IDS)).default([]),
  needs_profile_update: z.boolean().default(false),
  urgency: z.enum(['LOW', 'MEDIUM', 'RED_FLAG']).default('LOW'),
  detected_new_conditions: z.array(z.string()).default([]),
});

const ROUTER_SYSTEM_PROMPT = `Eres un enrutador semántico ligero de precisión clínica para un agente nutricional de WhatsApp.
Devuelve EXCLUSIVAMENTE un objeto JSON válido con este esquema exacto:
{
  "primary_skills": string[],
  "secondary_skills": string[],
  "needs_profile_update": boolean,
  "urgency": "LOW" | "MEDIUM" | "RED_FLAG",
  "detected_new_conditions": string[]
}

REGLAS ESTRICTAS:
1. Selecciona entre 1 y 2 skills de Capa 1 (primary_skills):
   - "01-linea-base": actualización de ficha biológica, medidas, reevaluación mes 4.
   - "02-equilibrio-hidroelectrolitico": hidratación, suero con sal sin refinar, sed, mareos, calambres, bebidas.
   - "03-alimentacion-alta-densidad": comidas diarias, grasas reales, proteínas, fermentados, platos peruanos, compras.
   - "04-descanso-hepatico-ventanas": cena temprana, horarios, ventanas nutricionales, ayuno, descanso hepático.
   - "05-condiciones-especificas": síntomas, digestivo, gastritis, menopausia, vesícula, apéndice, hígado graso, condiciones clínicas.
   - "06-vida-social-y-rescate": reuniones, calle, alcohol, gustos conscientes (panetón, pizza, buffets), rescate, familia.
   - "07-mantenimiento-y-fuerza": fase 3, mantenimiento, oscilación metabólica, almidón resistente, fuerza, piernas, deporte.
   - "08-escalamiento-y-examenes": exámenes de sangre/orina/ecografía, presión/glucosa, síntomas de alarma, derivación médica.
   - "09-respaldo-cientifico-y-debates": estudios científicos (PURE, JACC, NEJM), objeciones médicas/familiares, tiempos biológicos.
   (NO elijas "00-embudo-cierre" para usuarios activos).

2. Capa 2 (secondary_skills) — MÁXIMO 1 y SOLO bajo demanda explícita (en conversaciones rutinarias devuelve []):
   - "10-profundizacion-fisiologica": SOLO si pide profundización fisiológica específica (regla de parada automática del suero, compensación de café/vino en vecindad temporal, filtros de agua vs electrolitos, hierbas colagogas, cierre "a la francesa", 4 estados adaptativos, autofagia, GLP-1/Ozempic, o trasplantados/inmunosupresores). Invocable desde 02, 03, 04, 05, 06 o 09.
   - "11-sueno-ritmos-e-insomnio": SOLO si ya cena temprano pero persiste el insomnio, reporta rumiación mental nocturna, pregunta por medicamentos nocturnos fuera de ventana, protocolo de dos ciclos o higiene térmica ("pies calientes, cabeza fría"). Invocable desde 04, 05 o 07.

3. Marca needs_profile_update = true si el usuario menciona una condición médica, cirugía, embarazo o medicamento que NO figure en su perfil actual, e incluye etiquetas estandarizadas en detected_new_conditions (ej. "gastritis", "calculos_vesicula", "sin_vesicula", "sin_apendice", "hipertension", "diabetes_medicada", "enfermedad_renal", "embarazo_lactancia", "menopausia", "estres_cronico_insomnio", "trasplante_inmunosupresores").`;

/**
 * Enforza límites duros de Capa 1 (máx. 2) y Capa 2 (máx. 1 y solo si tiene padre compatible).
 */
export function enforceLayerLimits(
  rawPrimary: PrimarySkillId[],
  rawSecondary: SecondarySkillId[],
  userStatus: UserRecord['status']
): { primary: PrimarySkillId[]; secondary: SecondarySkillId[] } {
  // Nunca inyectar 00-embudo-cierre en usuarios activos
  const filteredPrimary = rawPrimary.filter((skill) =>
    userStatus === 'LEAD' ? true : skill !== '00-embudo-cierre'
  );

  const uniquePrimary = Array.from(new Set(filteredPrimary)).slice(0, MAX_PRIMARY_SKILLS_PER_TURN);
  if (uniquePrimary.length === 0) {
    uniquePrimary.push(
      userStatus === 'ACTIVO_FASE_3'
        ? '07-mantenimiento-y-fuerza'
        : '03-alimentacion-alta-densidad'
    );
  }

  const compatibleSecondary = Array.from(new Set(rawSecondary)).filter((sec) => {
    const allowedParents = SECONDARY_SKILL_PARENTS[sec];
    return uniquePrimary.some((p) => allowedParents.includes(p));
  });

  return {
    primary: uniquePrimary,
    secondary: compatibleSecondary.slice(0, MAX_SECONDARY_SKILLS_PER_TURN),
  };
}

/**
 * Fallback heurístico si el clasificador JSON remoto falla o devuelve JSON malformado.
 */
function fallbackHeuristicRoute(
  messageText: string,
  user: UserRecord,
  profile: BiologicalProfileRecord
): RouteDecision {
  const lower = messageText.toLowerCase();
  const primary: PrimarySkillId[] = [];
  const secondary: SecondarySkillId[] = [];

  if (/(examen|an[aá]lisis|laboratorio|creatinina|glucosa|triglic[eé]ridos|colesterol|ecograf[ií]a|endoscopia)/i.test(lower)) {
    primary.push('08-escalamiento-y-examenes');
  }
  if (/(suero|sal\b|sal de maras|hidrat|agua|sed|calambre|mareo|bicarbonato|electrolito|filtro de agua)/i.test(lower)) {
    primary.push('02-equilibrio-hidroelectrolitico');
  }
  if (/(cena|ayuno|ventana|horario|h[ií]gado|3\s*a\.?m|2\s*a\.?m|insomnio|dormir|sue[ñn]o)/i.test(lower)) {
    primary.push('04-descanso-hepatico-ventanas');
  }
  if (/(gastritis|reflujo|ves[ií]cula|c[aá]lculo|ap[eé]ndice|menopausia|estre[ñn]imiento|ansiedad|tiroides)/i.test(lower)) {
    primary.push('05-condiciones-especificas');
  }
  if (/(fiesta|reuni[oó]n|cumplea[ñn]os|panet[oó]n|pizza|buffet|alcohol|cerveza|pisco|resaca|calle)/i.test(lower)) {
    primary.push('06-vida-social-y-rescate');
  }
  if (/(estudio|pure\b|jacc|nejm|ciencia|evidencia|m[eé]dico me dijo|por qu[eé] dicen)/i.test(lower)) {
    primary.push('09-respaldo-cientifico-y-debates');
  }
  if (
    user.status === 'ACTIVO_FASE_3' ||
    /(mantenimiento|fuerza|gimnasio|piernas|sarcopenia|creatina|almid[oó]n resistente|oscilaci[oó]n)/i.test(lower)
  ) {
    primary.push('07-mantenimiento-y-fuerza');
  }
  if (primary.length === 0) {
    primary.push('03-alimentacion-alta-densidad');
  }

  // Triggers específicos de Capa 2
  if (
    /(insomnio|rumiaci[oó]n|pies calientes|cabeza fr[ií]a|dos ciclos|medicamento nocturno|despierto a las 3)/i.test(
      lower
    )
  ) {
    secondary.push('11-sueno-ritmos-e-insomnio');
  } else if (
    /(parada autom[aá]tica|vecindad temporal|filtro(s)? de agua|colagog|boldo|diente de le[oó]n|a la francesa|autofagia|glp-?1|ozempic|cuatro estados|4 estados)/i.test(
      lower
    )
  ) {
    secondary.push('10-profundizacion-fisiologica');
  }

  const enforced = enforceLayerLimits(primary, secondary, user.status);
  return {
    primary_skills: enforced.primary,
    secondary_skills: enforced.secondary,
    needs_profile_update: profile.baseline_conditions.length === 0 && !user.baseline_locked,
    urgency: enforced.primary.includes('08-escalamiento-y-examenes') ? 'MEDIUM' : 'LOW',
    detected_new_conditions: [],
    reason: 'Clasificación fallback heurística.',
    override_applied: false,
  };
}

export class SkillRouter {
  constructor(private readonly classifier: JsonClassifierClient) {}

  async route(input: RoutingInput): Promise<RouteDecision> {
    // Prioridad 1 y 2: Overrides deterministas
    const deterministic = evaluateDeterministicOverrides(input);
    if (deterministic) {
      return deterministic;
    }

    // Prioridad 3: Clasificación semántica ligera (DeepSeek Chat JSON)
    const userPayload = JSON.stringify({
      user_status: input.user.status,
      traffic_light: input.user.traffic_light,
      existing_conditions: input.profile.baseline_conditions,
      message: input.messageText,
    });

    try {
      const rawJson = await this.classifier.classifyJson(ROUTER_SYSTEM_PROMPT, userPayload);
      const parsedJson = JSON.parse(rawJson);
      const validated = routerResponseSchema.parse(parsedJson);

      const enforced = enforceLayerLimits(
        validated.primary_skills,
        validated.secondary_skills,
        input.user.status
      );

      // Si el router semántico detecta RED_FLAG, asegurar 08 en Capa 1
      let finalPrimary = enforced.primary;
      if (
        validated.urgency === 'RED_FLAG' &&
        !finalPrimary.includes('08-escalamiento-y-examenes')
      ) {
        const mergedPrimary: PrimarySkillId[] = ['08-escalamiento-y-examenes', ...finalPrimary];
        finalPrimary = mergedPrimary.slice(0, MAX_PRIMARY_SKILLS_PER_TURN);
      }

      return {
        primary_skills: finalPrimary,
        secondary_skills: enforced.secondary,
        needs_profile_update: validated.needs_profile_update,
        urgency: validated.urgency,
        detected_new_conditions: validated.detected_new_conditions,
        reason: 'Clasificación semántica ligera (DeepSeek JSON).',
        override_applied: false,
      };
    } catch {
      return fallbackHeuristicRoute(input.messageText, input.user, input.profile);
    }
  }
}
