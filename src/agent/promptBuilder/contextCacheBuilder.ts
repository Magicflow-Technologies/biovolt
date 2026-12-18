import type {
  LabFlagCode,
  PrimarySkillId,
  SecondarySkillId,
} from '../../config/constants.js';
import type {
  BiologicalProfileRecord,
  ConversationMessageRecord,
  UserRecord,
} from '../../db/types.js';
import type { ClinicalGuardrailEvaluation } from '../guardrails/clinicalGuardrails.js';
import type { SkillLoader } from '../loader/skillLoader.js';
import {
  formatChecklistForPrompt,
  resolveEffectiveChecklist,
} from '../memory/learningChecklist.js';

export interface LlmChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ContextBuildInput {
  skillLoader: SkillLoader;
  primarySkills: readonly PrimarySkillId[];
  secondarySkills: readonly SecondarySkillId[];
  user: UserRecord;
  profile: BiologicalProfileRecord;
  labFlags: readonly LabFlagCode[];
  guardrails: ClinicalGuardrailEvaluation;
  recentMessages: readonly ConversationMessageRecord[];
  currentUserMessage: string;
  ephemeralLabSummary?: string | null;
  thirdPartyDetected?: boolean;
  historyLimit?: number;
}

export interface BuiltPromptMessages {
  messages: LlmChatMessage[];
  orderedPrimarySkills: PrimarySkillId[];
  orderedSecondarySkills: SecondarySkillId[];
}

/**
 * Constructor de mensajes optimizado para DeepSeek Context Caching:
 * 1. `system` #1 (ESTÁTICO Y CACHEABLE): instructions.md + skills .md completos en orden determinista.
 * 2. `system` #2 (DINÁMICO POR USUARIO): ficha biológica viva, lab flags, candados hardcoded y control de fases.
 * 3. `messages` (HISTORIAL ACOTADO): últimos 10–12 mensajes + turno actual.
 */
export function buildContextCachedMessages(input: ContextBuildInput): BuiltPromptMessages {
  const rawCountry = (input.profile.country ?? '').trim();
  const isPeru =
    !rawCountry || rawCountry.toLowerCase() === 'perú' || rawCountry.toLowerCase() === 'peru';
  const effectiveCountry = isPeru ? 'Perú' : rawCountry;

  const { orderedPrimary, orderedSecondary, staticSystemContent } =
    input.skillLoader.getStaticPromptBundle(input.primarySkills, input.secondarySkills, {
      includeInternationalAdaptation: !isPeru,
    });

  const dynamicLines: string[] = [
    '=== CONTEXTO DINÁMICO DEL USUARIO (NO CACHEABLE) ===',
    `Nombre: ${input.user.full_name ?? 'Usuario'}`,
    `Estado actual: ${input.user.status}`,
    `Semáforo clínico efectivo: ${input.guardrails.forcedTrafficLight ?? input.user.traffic_light}`,
    `Línea base bloqueada (baseline_locked): ${input.user.baseline_locked ? 'TRUE' : 'FALSE'}`,
    `Inicio de fase (phase_started_at): ${input.user.phase_started_at ?? 'No iniciada'}`,
    `Próxima evaluación (next_evaluation_at): ${input.user.next_evaluation_at ?? 'Pendiente'}`,
    `Plan: ${input.user.plan_type} (suscripción: ${input.user.subscription_status})`,
    '',
    '### FICHA BIOLÓGICA VIVA (DATOS YA CARGADOS DE BD POR TELÉFONO — NO VOLVER A PREGUNTAR LO QUE YA FIGURA COMPLETO)',
    `- Edad: ${input.profile.age ?? 'No registrada'}${input.profile.birth_date ? ` (Nac.: ${input.profile.birth_date})` : ''}`,
    `- Sexo: ${input.profile.sex ?? 'No registrado'}`,
    `- País: ${effectiveCountry}`,
    ...(isPeru ? [`- Región Perú: ${input.profile.region_peru ?? 'No registrada'}`] : []),
    `- Talla / Peso / IMC: ${
      input.profile.height_cm ? `${input.profile.height_cm} cm` : 'Talla N/D'
    } · ${
      input.profile.weight_kg ? `${input.profile.weight_kg} kg` : 'Peso N/D'
    }${input.profile.bmi ? ` · IMC ${input.profile.bmi}` : ''}`,
    `- Referencia de cintura: ${input.profile.waist_reference ?? 'No registrada'}`,
    `- Nivel de alimentación: ${input.profile.diet_intensity ?? 'ESTRICTO (Fase 1 por defecto salvo candado médico)'}`,
    `- Experiencia previa con esta alimentación: ${
      input.profile.prior_diet_experience === 'MAS_DE_1_MES_FASE_2'
        ? 'YA LLEVA +1 MES CUMPLIENDO -> ARRANCAR EN FASE 2'
        : input.profile.prior_diet_experience === '2_A_4_SEMANAS'
          ? 'Lleva 2 a 4 semanas (reforzar Fase 1 o transición cercana a Fase 2)'
          : 'Recién empieza -> FASE 1 ESTRICTA obligatoria'
    }`,
    `- Rutina laboral: ${input.profile.work_routine ?? 'No registrada aún'}`,
    `- Tiempo disponible para cocinar: ${input.profile.available_cooking_time ?? 'No registrado'}`,
    `- Hábito de desayuno: ${input.profile.breakfast_habit ?? 'No registrado'}`,
    `- Modo de cocina / almuerzo: ${
      input.profile.cooking_mode === 'OLLA_FAMILIAR'
        ? 'OLLA_FAMILIAR (comparte misma olla en casa — regla "Una sola olla, platos a medida")'
        : input.profile.cooking_mode === 'COCINA_SEPARADA'
          ? 'COCINA_SEPARADA (cocina aparte o lleva táper propio)'
          : input.profile.cooking_mode === 'MENU_CALLE'
            ? 'MENU_CALLE (almuerza menú en calle — ANTICIPAR DESAYUNO FUERTE y estrategia de doble sopa/huevos+palta)'
            : 'No registrado'
    }`,
    `- Consumo actual de agua sola: ${
      input.profile.daily_water_intake ?? 'No registrado'
    } (PROHIBIDO recetar "2–3 L de agua sola"; en Fase 1 y 2 la bebida base es Suero Base casero según sed salvo candado HTA/renal; solo en Fase 3 / Oscilación se reintegra agua sola únicamente según sed real) · Comidas al día: ${
      input.profile.meals_per_day ?? '?'
    } · Horarios habituales: ${input.profile.meal_schedule ?? 'No registrados'}`,
    `- Grasa base elegida para cocinar: ${
      input.profile.preferred_cooking_fat === 'ACEITE_COCO'
        ? 'ACEITE_COCO (aceite de coco virgen)'
        : input.profile.preferred_cooking_fat === 'ACEITE_OLIVA'
          ? 'ACEITE_OLIVA (aceite de oliva extra virgen)'
          : input.profile.preferred_cooking_fat === 'MANTEQUILLA_REAL'
            ? 'MANTEQUILLA_REAL (mantequilla real de vaca, no margarina)'
            : 'MANTECA_CERDO (manteca natural de cerdo — Base #1 oficial)'
    } · Kit base (grasa natural, sal rosada, limón, palta): ${
      input.profile.base_staples_status === 'POR_CONSEGUIR'
        ? 'AÚN POR CONSEGUIR (indicarle en 1 línea comprar estos 4 insumos para arrancar)'
        : 'Disponible / fácil de conseguir'
    }`,
    `- Sueño (1-5) / Despertar 3 a.m. / Energía 4 p.m. (1-5): ${
      input.profile.sleep_quality_score ?? '?'
    } / ${
      input.profile.wakes_up_3am === true
        ? 'Sí'
        : input.profile.wakes_up_3am === false
          ? 'No'
          : '?'
    } / ${input.profile.afternoon_energy_score ?? '?'}`,
    `- Condiciones confirmadas (baseline_conditions): ${
      input.profile.baseline_conditions.length > 0
        ? input.profile.baseline_conditions.join(', ')
        : 'Ninguna registrada'
    }`,
    ...(input.profile.other_conditions_text
      ? [`- Otros diagnósticos/notas declarados en web: ${input.profile.other_conditions_text}`]
      : []),
    `- Medicamentos actuales: ${
      input.profile.medications.length > 0
        ? input.profile.medications.join(', ')
        : 'Ninguno registrado'
    }`,
    `- Preferencias alimentarias: ${JSON.stringify(input.profile.dietary_preferences)}`,
    `- Objetivos actuales: ${input.profile.current_goals ?? 'No registrados'}`,
    `- Códigos de laboratorio confirmados (user_lab_flags): ${
      input.labFlags.length > 0 ? input.labFlags.join(', ') : 'Ninguno'
    }`,
  ];

  if (input.profile.ai_intake_summary) {
    dynamicLines.push(
      '',
      '### RESUMEN ESTRATÉGICO DE INGRESO (GENERADO AL REGISTRARSE — PROHIBIDO REPETIR PREGUNTAS QUE YA ESTÁN AQUÍ)',
      input.profile.ai_intake_summary
    );
  }

  if (input.profile.onboarding_call_notes) {
    dynamicLines.push(
      '',
      '### ACUERDOS DE LA LLAMADA DE BIENVENIDA (ASESORA HUMANA — RESPETAR Y DAR CONTINUIDAD)',
      input.profile.onboarding_call_notes
    );
  }

  if (input.profile.conversation_summary) {
    dynamicLines.push(
      '',
      '### MEMORIA DE LARGO PLAZO / HILO DE CONVERSACIÓN (RESUMEN DE DÍAS ANTERIORES)',
      input.profile.conversation_summary
    );
  }

  const effectiveTraffic = input.guardrails.forcedTrafficLight ?? input.user.traffic_light;
  const learningSummary = resolveEffectiveChecklist({
    rawChecklist: input.profile.learning_checklist,
    baselineConditions: input.profile.baseline_conditions,
    labFlags: input.labFlags,
    trafficLight: effectiveTraffic,
  });
  dynamicLines.push(
    '',
    '### CHECKLIST DE CONCEPTOS DOMINADOS POR EL USUARIO (NO REPETIR LO EXPLICADO; OFRECER PENDIENTES SIN INSISTIR)',
    formatChecklistForPrompt(learningSummary)
  );

  if (input.profile.pending_profile_confirmations.length > 0) {
    const pendingSummary = input.profile.pending_profile_confirmations
      .map((p) => `${p.kind}=${p.value} (${p.label})`)
      .join('; ');
    dynamicLines.push(
      '',
      '### RF-05 — CONFIRMACIONES PENDIENTES DEL TITULAR',
      `Pendientes de confirmación expresa antes de guardar: ${pendingSummary}`,
      'Instrucción obligatoria: pide confirmación explícita al titular de que son datos propios antes de asumirlos en su plan.'
    );
  }

  if (input.thirdPartyDetected) {
    dynamicLines.push(
      '',
      '### ALERTA RF-05 — CONSULTA POR UN TERCERO DETECTADA',
      'El mensaje menciona a un familiar o tercero. PROHIBIDO dar protocolo personalizado para el tercero o guardar datos en la ficha del titular. Explica la regla de seguridad de 1 número = 1 ficha y ofrece Plan Familiar (salvo urgencia médica, en cuyo caso deriva a urgencias sin vender).'
    );
  }

  if (input.ephemeralLabSummary) {
    dynamicLines.push(
      '',
      '### EXTRACCIÓN EFÍMERA DE EXAMEN CLÍNICO (SOLO RAM — ARCHIVO YA PURGADO)',
      'Avisa brevemente al usuario que el archivo ya fue eliminado de memoria por privacidad, explica en lenguaje simple sin diagnosticar, destaca primero lo favorable y pide confirmación expresa (RF-05) antes de guardar etiquetas en su ficha.',
      input.ephemeralLabSummary
    );
  }

  dynamicLines.push('', input.guardrails.promptInjectionBlock);

  const limit = input.historyLimit ?? 12;
  const trimmedHistory = input.recentMessages.slice(-limit).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const messages: LlmChatMessage[] = [
    { role: 'system', content: staticSystemContent },
    { role: 'system', content: dynamicLines.join('\n') },
    ...trimmedHistory,
    { role: 'user', content: input.currentUserMessage },
  ];

  return {
    messages,
    orderedPrimarySkills: orderedPrimary,
    orderedSecondarySkills: orderedSecondary,
  };
}
