import type { ConversationalLlmClient } from '../deepseekClient.js';
import type { TrafficLight, UserStatus } from '../../db/types.js';
import type { SupportMessageRecord } from '../../support/supportChatStore.js';
import {
  buildInactivityFollowupMessage,
  extractFirstName,
  sanitizeMetaTemplateParam,
} from './proactiveFollowupService.js';

export type AdminSuggestionMode = 'PROACTIVE' | 'SUPPORT';

export interface AdminSuggestionUserContext {
  fullName: string;
  status: UserStatus;
  trafficLight: TrafficLight;
  planType: string;
  subscriptionStatus: string;
  inactiveDays: number;
  neverChatted: boolean;
  currentGoals: string | null;
  cookingMode: string | null;
  baselineConditions: string[];
  conversationSummary: string | null;
  aiIntakeSummary: string | null;
}

export interface AdminSuggestionResult {
  suggestion: string;
  source: 'AI' | 'FALLBACK';
}

const PROACTIVE_SYSTEM_PROMPT = `Eres el asistente operativo de BioVolt (acompañamiento de hábitos biológicos y nutrición real por WhatsApp).
Tu trabajo es redactar UN borrador corto para el parámetro {{2}} de una plantilla oficial de WhatsApp que el administrador revisará antes de enviar.

REGLAS OBLIGATORIAS:
1. La plantilla de WhatsApp YA empieza con: "Hola [Nombre], te escribe tu acompañante de BioVolt para compartirte una actualización sobre tu seguimiento:" y YA termina con: "Cuando tengas un momento, respóndeme por aquí si deseas continuar o tienes alguna consulta."
2. Por eso, NO escribas saludo ("Hola...") ni despedida. Escribe ÚNICAMENTE el texto central que va en {{2}}.
3. Máximo 320 caracteres, en un solo párrafo continuo (CERO saltos de línea, CERO listas con viñetas).
4. Tono humano, cálido, práctico y sin regaños. Retoma de forma natural el último punto del resumen de seguimiento (si existe) o su objetivo/fase actual para invitarlo a retomar sin culpa.
5. NUNCA menciones diagnósticos médicos, valores de laboratorio crudos ni marcas externas (mantén 100 % marca blanca BioVolt).
6. Responde únicamente con el texto final sugerido, sin comillas ni explicaciones previas.`;

const SUPPORT_SYSTEM_PROMPT = `Eres el asistente del equipo de Soporte de BioVolt ayudando al administrador a redactar una respuesta clara, empática y concisa para el chat de soporte dentro del portal web (/app).

REGLAS OBLIGATORIAS:
1. Redacta un borrador listo para que el administrador lo revise y envíe al usuario en español natural.
2. Usa el contexto de la cuenta (plan, estado, fase y resumen de seguimiento) y el último mensaje de soporte del cliente para responder de forma precisa y personalizada.
3. Máximo 550 caracteres. Directo al grano, amable y profesional.
4. Si el usuario pregunta algo médico grave, emergencias o ajuste de medicación, indica con claridad que debe consultarlo con su médico tratante.
5. Si el usuario reporta un problema técnico, de pago o cambio de número, responde de forma práctica indicando el siguiente paso o confirmando que el equipo lo revisa.
6. NUNCA inventes pagos confirmados ni datos que no estén en el contexto. NUNCA menciones marcas externas ni el nombre de otros usuarios.
7. Responde únicamente con el borrador del mensaje, sin comillas ni encabezados.`;

function stripOuterQuotes(text: string): string {
  const trimmed = text.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith('“') && trimmed.endsWith('”'))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function buildContextBlock(ctx: AdminSuggestionUserContext): string {
  const lines: string[] = [
    `Cliente: ${extractFirstName(ctx.fullName)}`,
    `Estado/Fase: ${ctx.status} | Semáforo: ${ctx.trafficLight}`,
    `Plan: ${ctx.planType} (${ctx.subscriptionStatus})`,
    ctx.neverChatted
      ? `Actividad WhatsApp: aún no escribe al bot (${ctx.inactiveDays} día(s) desde registro)`
      : `Actividad WhatsApp: ${ctx.inactiveDays} día(s) sin escribir`,
  ];

  if (ctx.currentGoals) lines.push(`Objetivo principal: ${ctx.currentGoals}`);
  if (ctx.cookingMode) lines.push(`Modalidad de comidas: ${ctx.cookingMode}`);
  if (ctx.baselineConditions.length > 0) {
    lines.push(`Condiciones declaradas: ${ctx.baselineConditions.join(', ')}`);
  }
  if (ctx.conversationSummary) {
    lines.push(`Último resumen de conversación (en qué se quedó): ${ctx.conversationSummary}`);
  } else if (ctx.aiIntakeSummary) {
    lines.push(`Resumen inicial de ficha web: ${ctx.aiIntakeSummary}`);
  } else {
    lines.push('Último resumen de conversación: aún sin resumen registrado.');
  }

  return lines.join('\n');
}

function buildSupportFallback(
  ctx: AdminSuggestionUserContext,
  recentSupportMessages: SupportMessageRecord[]
): string {
  const firstName = extractFirstName(ctx.fullName);
  const lastUserMsg = [...recentSupportMessages]
    .reverse()
    .find((m) => m.sender_role === 'USER');

  if (lastUserMsg) {
    return `Hola ${firstName}, gracias por escribirnos a Soporte BioVolt. Ya revisamos tu consulta sobre tu cuenta (${ctx.status}) y estamos verificando el detalle para ayudarte cuanto antes. ¿Podrías confirmarnos si necesitas apoyo con algún paso adicional?`;
  }

  return `Hola ${firstName}, te saluda el equipo de Soporte BioVolt. Vimos tu cuenta en estado ${ctx.status} y quedamos atentos por aquí para cualquier duda sobre tu acceso, pagos o seguimiento.`;
}

export async function generateAdminMessageSuggestion(input: {
  mode: AdminSuggestionMode;
  context: AdminSuggestionUserContext;
  recentSupportMessages?: SupportMessageRecord[];
  adminHint?: string | null;
  llmClient?: Pick<ConversationalLlmClient, 'generateReply'>;
}): Promise<AdminSuggestionResult> {
  const { mode, context, recentSupportMessages = [], adminHint, llmClient } = input;
  const contextBlock = buildContextBlock(context);
  const cleanHint = (adminHint ?? '').trim();

  if (llmClient) {
    try {
      if (mode === 'PROACTIVE') {
        const userPrompt = [
          'CONTEXTO DEL CLIENTE:',
          contextBlock,
          cleanHint ? `\nINDICACIÓN EXTRA DEL ADMIN: ${cleanHint}` : '',
          '\nRedacta ahora solo el texto para {{2}}:',
        ]
          .filter(Boolean)
          .join('\n');

        const res = await llmClient.generateReply(
          [
            { role: 'system', content: PROACTIVE_SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
          0.45
        );

        const cleaned = sanitizeMetaTemplateParam(stripOuterQuotes(res.content), 420);
        if (cleaned.length >= 12) {
          return { suggestion: cleaned, source: 'AI' };
        }
      } else {
        const historyLines = recentSupportMessages.slice(-8).map((m) => {
          const who = m.sender_role === 'ADMIN' ? 'Soporte' : 'Usuario';
          return `${who}: ${m.message}`;
        });

        const userPrompt = [
          'CONTEXTO DEL CLIENTE:',
          contextBlock,
          '\nHISTORIAL RECIENTE DEL CHAT DE SOPORTE:',
          historyLines.length > 0 ? historyLines.join('\n') : '(Sin mensajes previos)',
          cleanHint ? `\nINDICACIÓN EXTRA DEL ADMIN: ${cleanHint}` : '',
          '\nRedacta ahora la respuesta sugerida para el chat de soporte:',
        ]
          .filter(Boolean)
          .join('\n');

        const res = await llmClient.generateReply(
          [
            { role: 'system', content: SUPPORT_SYSTEM_PROMPT },
            { role: 'user', content: userPrompt },
          ],
          0.4
        );

        const cleaned = stripOuterQuotes(res.content).slice(0, 1200).trim();
        if (cleaned.length >= 10) {
          return { suggestion: cleaned, source: 'AI' };
        }
      }
    } catch {
      // Fall through to deterministic fallback below
    }
  }

  if (mode === 'PROACTIVE') {
    const fallback = buildInactivityFollowupMessage({
      status: context.status,
      conversationSummary: context.conversationSummary ?? context.aiIntakeSummary,
      currentGoals: context.currentGoals,
      inactiveDays: Math.max(1, context.inactiveDays),
    });
    return { suggestion: fallback, source: 'FALLBACK' };
  }

  return {
    suggestion: buildSupportFallback(context, recentSupportMessages),
    source: 'FALLBACK',
  };
}
