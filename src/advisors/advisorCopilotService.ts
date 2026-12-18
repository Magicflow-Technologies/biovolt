import type { ConversationalLlmClient } from '../agent/deepseekClient.js';
import type { SkillLoader } from '../agent/loader/skillLoader.js';
import { extractFirstName } from '../agent/proactive/proactiveFollowupService.js';
import type { AdvisorQueueClient } from './advisorStore.js';

export type CallMode = 'RED_ALERT' | 'BIENVENIDA_VIP' | 'CIERRE_VENTA';

export interface SpeechResult {
  callMode: CallMode;
  speech: string;
  source: 'AI' | 'FALLBACK' | 'CACHE';
}

export interface CopilotAnswerResult {
  answer: string;
  source: 'AI' | 'FALLBACK';
}

export const QUICK_OBJECTION_PROMPTS: ReadonlyArray<{ label: string; question: string }> = [
  {
    label: '¿Por qué sin frutas/verduras?',
    question:
      'El cliente pregunta por qué en Fase 1 no debe comer frutas, verduras, yogurt ni cereales si siempre le dijeron que son sanos.',
  },
  {
    label: '¿Manteca y colesterol?',
    question:
      'El cliente tiene miedo de cocinar con manteca de cerdo porque cree que le subirá el colesterol o le hará daño.',
  },
  {
    label: '¿Gastritis si no ceno?',
    question:
      'El cliente pregunta si dejar de cenar desde el día 1 le va a provocar gastritis, acidez o desmayo por hambre.',
  },
  {
    label: 'Solo almuerzo menú en calle',
    question:
      'El cliente dice que almuerza menú en la calle o en el trabajo y no tiene cómo cocinar platos especiales.',
  },
  {
    label: '¿Cuánto bajo la semana 1?',
    question:
      'El cliente pregunta cuántos kilos puede bajar la primera semana y si habrá efecto rebote.',
  },
  {
    label: '¿Cómo funciona el suero?',
    question:
      'El cliente pregunta qué es el suero hidratante, cómo se prepara en casa y cuántas veces tomarlo.',
  },
];

export function resolveCallMode(client: AdvisorQueueClient): CallMode {
  if (client.trafficLight === 'ROJO' || client.status === 'BLOQUEADO_ROJO') {
    return 'RED_ALERT';
  }
  if (client.subscriptionStatus === 'ACTIVE' && client.status !== 'LEAD') {
    return 'BIENVENIDA_VIP';
  }
  return 'CIERRE_VENTA';
}

function formatPreferredFat(fat: AdvisorQueueClient['preferredCookingFat']): string {
  switch (fat) {
    case 'MANTECA_CERDO':
      return 'Manteca de cerdo (opción #1)';
    case 'ACEITE_COCO':
      return 'Aceite de coco virgen';
    case 'ACEITE_OLIVA':
      return 'Aceite de oliva extra virgen';
    case 'MANTEQUILLA_REAL':
      return 'Mantequilla real sin sal';
    default:
      return 'Manteca de cerdo (sugerir como base #1)';
  }
}

function buildClientProfileBrief(client: AdvisorQueueClient): string {
  const firstName = extractFirstName(client.fullName);
  const location = client.country
    ? client.regionPeru
      ? `${client.country} (${client.regionPeru})`
      : client.country
    : client.regionPeru ?? 'No indicada';

  const heightMeters =
    typeof client.heightCm === 'number' && client.heightCm > 0
      ? `${(client.heightCm / 100).toFixed(2)} m`
      : 'No indicada';

  const lines = [
    `Nombre: ${firstName} (${client.fullName})`,
    `Estado cuenta: ${client.status} | Suscripción: ${client.subscriptionStatus} (${client.planType})`,
    `Semáforo clínico: ${client.trafficLight}`,
    `Ubicación: ${location} | Edad: ${client.age ?? '?'} | Sexo: ${client.sex ?? '?'}`,
    `Talla / Peso / IMC: ${heightMeters} / ${client.weightKg ? `${client.weightKg} kg` : '?'} / IMC ${client.bmi ?? '?'}`,
    `Objetivo principal: ${client.currentGoals ?? 'No especificado'}`,
    `Rutina laboral: ${client.workRoutine ?? 'No indicada'} | Modalidad cocina: ${client.cookingMode ?? 'No indicada'} | Tiempo cocina: ${client.availableCookingTime ?? 'No indicado'}`,
    `Desayuno habitual: ${client.breakfastHabit ?? 'No indicado'} | Horario comidas: ${client.mealSchedule ?? 'No indicado'} (${client.mealsPerDay ?? '?'} veces/día)`,
    `Agua diaria: ${client.dailyWaterIntake ?? 'No indicada'} | Experiencia previa en dieta: ${client.priorDietExperience ?? 'PRIMERA_VEZ'}`,
    `Grasa elegida: ${formatPreferredFat(client.preferredCookingFat)} | Kit base (manteca/sal rosada/limón/palta): ${client.baseStaplesStatus ?? 'No confirmado'}`,
    `Condiciones declaradas: ${client.baselineConditions.length > 0 ? client.baselineConditions.join(', ') : 'Ninguna'}`,
  ];

  if (client.otherConditionsText) {
    lines.push(`Otras condiciones escritas: ${client.otherConditionsText}`);
  }
  if (client.medications.length > 0) {
    lines.push(`Medicamentos declarados: ${client.medications.join(', ')}`);
  }
  if (client.aiIntakeSummary) {
    lines.push(`Resumen de ingreso IA: ${client.aiIntakeSummary}`);
  }
  if (client.conversationSummary) {
    lines.push(`Último resumen de chat WhatsApp: ${client.conversationSummary}`);
  }
  if (client.onboardingCallNotes) {
    lines.push(`Notas de llamada anterior: ${client.onboardingCallNotes}`);
  }

  return lines.join('\n');
}

function buildFallbackSpeech(client: AdvisorQueueClient, callMode: CallMode): string {
  const firstName = extractFirstName(client.fullName);

  if (callMode === 'RED_ALERT') {
    return [
      '🛑 ALERTA SEMÁFORO ROJO — NO VENDER NI INDICAR DIETA',
      '',
      `1. APERTURA RESPONSABLE (30 s):`,
      `"Hola ${firstName}, te saluda el equipo de bienvenida de BioVolt. Revisamos tu ficha y te llamo personalmente porque priorizamos tu seguridad por encima de todo."`,
      '',
      '2. EXPLICACIÓN CLARA (1 min):',
      `"Vimos que registraste una condición delicada (${client.baselineConditions.join(', ') || client.otherConditionsText || 'condición de cuidado médico'}). En BioVolt nuestro protocolo nutricional de Fase 1 NO se aplica en estos casos sin supervisión médica directa."`,
      '',
      '3. CIERRE ÉTICO (30 s):',
      `"Por responsabilidad no podemos activar tu suscripción ni cobrarte. Te recomendamos consultarlo directamente con tu médico tratante. Muchas gracias por confiar en nosotros."`,
    ].join('\n');
  }

  const bmiNote =
    client.bmi && client.bmi >= 25
      ? `con tu talla y peso actual (IMC ${client.bmi}) nuestro objetivo realista de la primera semana es desinflamar y bajar entre 2 y 3 kilos sin efecto rebote`
      : `nuestro objetivo de la primera semana es desinflamar tu metabolismo, estabilizar tu energía y mejorar cómo te sientes desde los primeros días`;

  const closingBlock =
    callMode === 'BIENVENIDA_VIP'
      ? [
          '4. CIERRE DE BIENVENIDA Y WHATSAPP OFICIAL (1 min):',
          `"¡Felicitaciones por activar tu plan, ${firstName}! Te llamo desde el número de bienvenida, pero recuerda que tu acompañamiento diario de desayunos, almuerzos y dudas será en el chat oficial de BioVolt que ya te escribió por WhatsApp. ¿Te queda claro con qué desayunas mañana?"`,
        ].join('\n')
      : [
          '4. CIERRE DE VENTA Y LINK DE PAGO (1 min):',
          `"${firstName}, si arrancamos mañana con estas reglas simples en 7 días vas a notar la diferencia en ropa, energía e hinchazón. Te envío ahora mismo por este WhatsApp tu enlace directo de pago para activar tu acompañamiento diario en nuestro chat oficial de BioVolt. ¿Prefieres empezar con el plan mensual o el trimestral que ahorra 17 %?"`,
        ].join('\n');

  return [
    `1. APERTURA Y MINI-DIAGNÓSTICO (30 s):`,
    `"Hola ${firstName}, te saluda el equipo de bienvenida de BioVolt. Revisé la ficha que llenaste (${client.currentGoals || 'tu objetivo de salud'}) y quiero contarte en 4 minutos cómo vas a arrancar. Por tus datos, ${bmiNote}."`,
    '',
    '2. LAS 3 REGLAS NO NEGOCIABLES DE FASE 1 (1 min 30 s):',
    `"Primero, tu kit base en casa: ${formatPreferredFat(client.preferredCookingFat)}, sal rosada o de mar, limón y palta (chau aceites vegetales procesados y azúcar). Segundo, en Fase 1 cortamos harinas, pan, arroz, lácteos, yogurt, frutas y verduras para resetear tu cuerpo — y recuerda que esto NO es para siempre, es solo la primera fase para sanar tu cuerpo y pronto volverás a disfrutar tus comidas. Tercero, dejamos litros de agua sola sin minerales (pásate al suero casero suave con ½ cdta de sal rosada + limón al despertar y en la tarde para soltar retención en 72 horas) y desde el día 1 dejamos la cena sólida: después de las 7 p. m. solo caldo de huesos o caldito de pollo sin harinas ni papa."`,
    '',
    '3. TU DÍA 1 Y AVISO DE FALSA HAMBRE (1 min):',
    `"Mañana empezamos con un desayuno fuerte en proteínas y grasa real (ej. huevos fritos en tu grasa base con palta) para que no pases hambre en el almuerzo (${client.cookingMode || 'adaptado a tu rutina'}). Los primeros 3 días tu cerebro te pedirá carbohidratos como falsa hambre: ahí tomas tu suero (agua + pizca de sal rosada + limón) y se pasa sin darte gastritis."`,
    '',
    closingBlock,
  ].join('\n');
}

export async function generateOnboardingCallSpeech(input: {
  client: AdvisorQueueClient;
  skillLoader?: SkillLoader;
  llmClient?: Pick<ConversationalLlmClient, 'generateReply'>;
}): Promise<SpeechResult> {
  const { client, skillLoader, llmClient } = input;
  const callMode = resolveCallMode(client);

  // Semáforo ROJO siempre usa guion determinista estricto de derivación (nunca improvisa dieta)
  if (callMode === 'RED_ALERT') {
    return {
      callMode,
      speech: buildFallbackSpeech(client, callMode),
      source: 'FALLBACK',
    };
  }

  if (!llmClient) {
    return {
      callMode,
      speech: buildFallbackSpeech(client, callMode),
      source: 'FALLBACK',
    };
  }

  try {
    const isForeign = Boolean(
      client.country &&
        client.country
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '') !== 'peru'
    );

    const knowledgeBlock = skillLoader
      ? skillLoader.getStaticPromptBundle(
          [
            '00-embudo-cierre',
            '01-linea-base',
            '02-equilibrio-hidroelectrolitico',
            '03-alimentacion-alta-densidad',
          ],
          [],
          { includeInternationalAdaptation: isForeign }
        ).staticSystemContent
      : '';

    const modeObjective =
      callMode === 'BIENVENIDA_VIP'
        ? 'OBJETIVO DE LA LLAMADA: BIENVENIDA VIP (el cliente YA PAGÓ). Felicitarlo, generar seguridad, dejar clarísimas las reglas de Fase 1 + su Día 1, y confirmar que continuará su seguimiento diario en el WhatsApp OFICIAL de BioVolt (no en el número desde el que llama la asesora).'
        : 'OBJETIVO DE LA LLAMADA: CIERRE DE VENTA (el cliente se acaba de registrar como LEAD y aún NO paga). Generar máxima confianza con su ficha personalizada, explicar de forma simple y directa cómo logrará resultados en 7 días sin efecto rebote, y cerrar enviándole el enlace directo de pago por WhatsApp.';

    const systemPrompt = [
      knowledgeBlock,
      '',
      '=== ROL ACTUAL: GENERADOR DE SPEECH TELEFÓNICO PARA ASESORA HUMANA DE BIOVOLT ===',
      'Redacta un GUION TELEFÓNICO (speech) listo para que la asesora lo lea en voz alta durante una llamada de WhatsApp de 4 a 5 minutos.',
      modeObjective,
      '',
      'FORMATO OBLIGATORIO (4 bloques numerados cortos, fáciles de leer en pantalla):',
      '1. APERTURA Y MINI-DIAGNÓSTICO (30 s): Saludo por nombre, demostrar que leímos su ficha (talla/peso/meta/rutina) + meta concreta de la semana 1.',
      '2. LAS 3 REGLAS NO NEGOCIABLES DE FASE 1 (1 min 30 s): Kit base (manteca de cerdo como #1 o la grasa elegida, sal rosada, limón y palta), cero harinas/azúcar/lácteos/frutas/verduras en Fase 1, GANCHO DEL SUERO (dejar litros de agua sola sin minerales y pasarse al suero casero suave con ½ cdta los días 1–2 al despertar y en la tarde para soltar hinchazón en 48–72 h, respetando candados HTA/riñón/gastritis) y CERO cena sólida desde el día 1 (solo caldo de huesos/pollo sin harinas antes de las 7 pm o suero).',
      '3. SU DÍA 1 ATERRIZADO + FALSA HAMBRE + ALIENTO (1 min): 1 desayuno concreto + 1 estrategia concreta para su almuerzo según su modalidad real (olla familiar, cocina propia o menú en la calle) + advertencia breve de falsa hambre y suero + frase cálida y emotiva recordándole que esta primera fase NO es para siempre, que es solo para sanar su cuerpo y pronto volverá a disfrutar sus comidas con paciencia.',
      '4. CIERRE (1 min): Aclarar que el seguimiento diario es en el chat OFICIAL de BioVolt (no en este número de llamada) + cierre según el modo (enviar link de pago si es LEAD, o confirmar su primer mensaje al bot si ya pagó).',
      '',
      'REGLAS ESTRICTAS:',
      '- Tono hablado, natural, cercano y seguro (frases entre comillas listas para leer).',
      '- Adapta los nombres de alimentos al país del cliente si no es de Perú.',
      '- Si tiene gastritis o sin vesícula, menciona brevemente el cuidado que tendremos con su caso para darle tranquilidad.',
      '- 100 % marca blanca BioVolt. NO inventes datos clínicos.',
      '- Máximo 320 palabras en total para que no sea largo de leer en llamada.',
    ]
      .filter(Boolean)
      .join('\n');

    const res = await llmClient.generateReply(
      [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: `FICHA COMPLETA DEL CLIENTE:\n${buildClientProfileBrief(client)}\n\nGenera ahora el speech de 4 bloques:`,
        },
      ],
      0.45
    );

    const text = res.content.trim();
    if (text.length >= 80) {
      return { callMode, speech: text, source: 'AI' };
    }
  } catch {
    // Fallback determinista abajo
  }

  return {
    callMode,
    speech: buildFallbackSpeech(client, callMode),
    source: 'FALLBACK',
  };
}

export async function answerLiveCallQuestion(input: {
  client: AdvisorQueueClient;
  question: string;
  skillLoader?: SkillLoader;
  llmClient?: Pick<ConversationalLlmClient, 'generateReply'>;
}): Promise<CopilotAnswerResult> {
  const { client, question, skillLoader, llmClient } = input;
  const cleanQuestion = question.trim();

  if (client.trafficLight === 'ROJO' || client.status === 'BLOQUEADO_ROJO') {
    return {
      answer:
        '🛑 Este cliente está en Semáforo ROJO. Dile amablemente: "Por tu condición médica necesitamos que cualquier cambio nutricional sea guiado directamente por tu médico tratante; por responsabilidad no podemos darte indicaciones de dieta ni cobrarte."',
      source: 'FALLBACK',
    };
  }

  if (llmClient) {
    try {
      const isForeign = Boolean(
        client.country &&
          client.country
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '') !== 'peru'
      );

      const knowledgeBlock = skillLoader
        ? skillLoader.getStaticPromptBundle(
            [
              '00-embudo-cierre',
              '01-linea-base',
              '02-equilibrio-hidroelectrolitico',
              '03-alimentacion-alta-densidad',
              '09-respaldo-cientifico-y-debates',
            ],
            [],
            { includeInternationalAdaptation: isForeign }
          ).staticSystemContent
        : '';

      const systemPrompt = [
        knowledgeBlock,
        '',
        '=== MODO TELEPROMPTER: COPILOTO EN VIVO PARA ASESORA DURANTE UNA LLAMADA ===',
        'La asesora está HABLANDO POR TELÉFONO con el cliente ahora mismo y necesita leer tu respuesta en 3 segundos sin silencios incómodos.',
        '',
        'REGLAS OBLIGATORIAS:',
        '1. Responde ULTRA CORTO: 1 párrafo breve de 2 a 4 líneas listo para leer en voz alta (máx. 85 palabras), usando la filosofía exacta de BioVolt (manteca de cerdo/sal rosada/limón/palta como base #1, cero cena sólida desde el día 1, estrategia firme en Fase 1).',
        '2. Personaliza la respuesta a la ficha de ESTE cliente (sus condiciones como gastritis o sin vesícula, su país, su modalidad de cocina).',
        '3. Al final agrega UNA sola línea corta empezando con "👉 Si insiste:" con una contra-respuesta de 1 frase.',
        '4. Si la pregunta es sobre emergencias, síntomas graves o cambiar dosis de medicamentos, indica decirle que consulte a su médico tratante.',
        '5. 100 % marca blanca BioVolt. Sin introducciones como "¡Claro! Aquí tienes la respuesta:".',
      ]
        .filter(Boolean)
        .join('\n');

      const res = await llmClient.generateReply(
        [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `FICHA DEL CLIENTE EN LLAMADA:\n${buildClientProfileBrief(client)}\n\nPREGUNTA / OBJECIÓN DEL CLIENTE EN VIVO:\n${cleanQuestion}`,
          },
        ],
        0.35
      );

      const answer = res.content.trim();
      if (answer.length >= 15) {
        return { answer, source: 'AI' };
      }
    } catch {
      // Fallback debajo
    }
  }

  return {
    answer:
      'Dile con seguridad: "En Fase 1 priorizamos desinflamar rápido usando proteínas reales, grasa buena (manteca de cerdo, palta o la que elegiste), sal rosada, limón y suero hidratante, sin harinas ni cena sólida después de las 7 p. m. Si te cuesta algún alimento puntual, lo adaptamos en el chat oficial de BioVolt sin romper la regla."\n👉 Si insiste: recuérdale que la primera semana es el reseteo clave y el cuerpo se adapta en pocos días.',
    source: 'FALLBACK',
  };
}
