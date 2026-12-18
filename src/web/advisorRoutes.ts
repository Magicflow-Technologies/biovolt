import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  answerLiveCallQuestion,
  generateOnboardingCallSpeech,
  QUICK_OBJECTION_PROMPTS,
  resolveCallMode,
} from '../advisors/advisorCopilotService.js';
import type { AdvisorStore, OnboardingCallStatus } from '../advisors/advisorStore.js';
import type { ConversationalLlmClient } from '../agent/deepseekClient.js';
import type { SkillLoader } from '../agent/loader/skillLoader.js';
import { generateAdminMessageSuggestion } from '../agent/proactive/adminSuggestionService.js';
import type { SupportChatStore } from '../support/supportChatStore.js';
import {
  ADMIN_SESSION_COOKIE,
  ADVISOR_SESSION_COOKIE,
  clearSessionCookie,
  extractJsonBody,
  getCookieFromRequest,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './sessionAuth.js';

export interface AdvisorRoutesOptions {
  webDir: string;
  advisorStore: AdvisorStore;
  supportChatStore?: SupportChatStore;
  skillLoader?: SkillLoader;
  llmClient?: Pick<ConversationalLlmClient, 'generateReply'>;
  sessionSecret: string;
  isProduction: boolean;
  appPublicUrl?: string;
  onAdvisorAudit?: (
    targetUserId: string | null,
    action: string,
    details: Record<string, unknown>
  ) => Promise<void>;
}

interface AuthenticatedAdvisor {
  id: string | null;
  fullName: string;
  email: string;
  isSuperAdmin: boolean;
}

async function requireAdvisorSession(
  req: FastifyRequest,
  reply: FastifyReply,
  options: Pick<AdvisorRoutesOptions, 'advisorStore' | 'sessionSecret'>
): Promise<AuthenticatedAdvisor | null> {
  const advisorCookie = getCookieFromRequest(req, ADVISOR_SESSION_COOKIE);
  const advisorSession = verifySessionToken(advisorCookie, options.sessionSecret, 'advisor');
  if (advisorSession) {
    const advisor = await options.advisorStore.getAdvisorById(advisorSession.sub);
    if (advisor && advisor.active) {
      return {
        id: advisor.id,
        fullName: advisor.full_name,
        email: advisor.email,
        isSuperAdmin: false,
      };
    }
    clearSessionCookie(reply, ADVISOR_SESSION_COOKIE);
    void reply
      .code(401)
      .send({ error: 'Tu cuenta de asesora fue desactivada o la sesión expiró.' });
    return null;
  }

  // Permite al Super Admin previsualizar/operar el panel /asesor si ya inició sesión en /admin
  const adminCookie = getCookieFromRequest(req, ADMIN_SESSION_COOKIE);
  const adminSession = verifySessionToken(adminCookie, options.sessionSecret, 'admin');
  if (adminSession) {
    return {
      id: null,
      fullName: 'Administrador BioVolt',
      email: 'admin@biovolt',
      isSuperAdmin: true,
    };
  }

  void reply.code(401).send({ error: 'Inicia sesión con tu cuenta de asesora.' });
  return null;
}

function buildDirectPaymentLink(
  userId: string,
  appPublicUrl: string | undefined,
  sessionSecret: string
): string | null {
  if (!appPublicUrl) return null;
  const cleanBase = appPublicUrl.replace(/\/+$/, '');
  const token = signSessionToken(
    {
      role: 'user',
      sub: userId,
      exp: Date.now() + 72 * 60 * 60 * 1000,
    },
    sessionSecret
  );
  return `${cleanBase}/pagar?t=${encodeURIComponent(token)}`;
}

const advisorLoginSchema = z.object({
  email: z.string().trim().email('Ingresa un correo válido'),
  password: z.string().min(1, 'Ingresa tu contraseña'),
});

const speechRequestSchema = z.object({
  forceRegenerate: z.boolean().optional().default(false),
});

const copilotQuestionSchema = z.object({
  question: z.string().trim().min(2, 'Escribe la duda o pregunta del cliente').max(600),
});

const callOutcomeSchema = z.object({
  status: z.enum(['PENDIENTE', 'NO_CONTESTO', 'REAGENDAR', 'COMPLETADA']),
  notes: z.string().trim().max(1000).optional().nullable(),
});

const supportReplySchema = z.object({
  message: z.string().trim().min(1, 'Escribe una respuesta').max(1500),
});

export function registerAdvisorRoutes(app: FastifyInstance, options: AdvisorRoutesOptions): void {
  const advisorHtmlPath = path.join(options.webDir, 'advisor.html');
  const advisorJsPath = path.join(options.webDir, 'advisor.js');

  app.get('/asesor', async (_req, reply) => {
    const html = await readFile(advisorHtmlPath, 'utf-8');
    return reply.code(200).type('text/html; charset=utf-8').send(html);
  });

  app.get('/advisor.js', async (_req, reply) => {
    const js = await readFile(advisorJsPath, 'utf-8');
    return reply.code(200).type('application/javascript; charset=utf-8').send(js);
  });

  app.post('/api/advisor/login', async (req: FastifyRequest, reply: FastifyReply) => {
    const parsed = advisorLoginSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: parsed.error.issues[0]?.message ?? 'Credenciales inválidas.' });
    }

    const advisor = await options.advisorStore.getAdvisorByEmail(parsed.data.email);
    if (!advisor || !verifyPassword(parsed.data.password, advisor.password_hash)) {
      return reply.code(401).send({ error: 'Correo o contraseña incorrectos.' });
    }

    if (!advisor.active) {
      return reply.code(403).send({
        error: 'Tu cuenta de asesora está desactivada. Consulta con el administrador.',
      });
    }

    const maxAgeSeconds = 12 * 60 * 60;
    const token = signSessionToken(
      {
        role: 'advisor',
        sub: advisor.id,
        exp: Date.now() + maxAgeSeconds * 1000,
      },
      options.sessionSecret
    );

    await options.advisorStore.touchAdvisorLogin(advisor.id).catch(() => undefined);
    setSessionCookie(reply, ADVISOR_SESSION_COOKIE, token, maxAgeSeconds, options.isProduction);

    return reply.code(200).send({
      ok: true,
      advisor: {
        id: advisor.id,
        fullName: advisor.full_name,
        email: advisor.email,
      },
    });
  });

  app.post('/api/advisor/logout', async (_req, reply) => {
    clearSessionCookie(reply, ADVISOR_SESSION_COOKIE);
    return reply.code(200).send({ ok: true });
  });

  app.get('/api/advisor/me', async (req: FastifyRequest, reply: FastifyReply) => {
    const advisor = await requireAdvisorSession(req, reply, options);
    if (!advisor) return;
    return reply.code(200).send({ advisor });
  });

  // Cola de llamadas de bienvenida / cierre de venta (sin acciones destructivas ni de cobro manual)
  app.get('/api/advisor/queue', async (req: FastifyRequest, reply: FastifyReply) => {
    const advisor = await requireAdvisorSession(req, reply, options);
    if (!advisor) return;

    const query = req.query as Record<string, string | undefined>;
    const q = (query.q ?? '').trim().toLowerCase();
    const filter = (query.filter ?? 'ALL').toUpperCase();

    const rows = await options.advisorStore.listOnboardingCallQueue();

    let clients = rows.map((client) => {
      const callMode = resolveCallMode(client);
      const canOfferPayment = callMode === 'CIERRE_VENTA';
      return {
        ...client,
        callMode,
        directPaymentUrl: canOfferPayment
          ? buildDirectPaymentLink(client.userId, options.appPublicUrl, options.sessionSecret)
          : null,
      };
    });

    if (q) {
      clients = clients.filter(
        (c) =>
          c.fullName.toLowerCase().includes(q) ||
          c.phoneNumber.toLowerCase().includes(q) ||
          (c.email ?? '').toLowerCase().includes(q) ||
          (c.country ?? '').toLowerCase().includes(q)
      );
    }

    if (filter === 'PENDIENTES') {
      clients = clients.filter((c) => c.onboardingCallStatus !== 'COMPLETADA');
    } else if (filter === 'POR_CERRAR') {
      clients = clients.filter(
        (c) => c.callMode === 'CIERRE_VENTA' && c.onboardingCallStatus !== 'COMPLETADA'
      );
    } else if (filter === 'YA_PAGO') {
      clients = clients.filter(
        (c) => c.callMode === 'BIENVENIDA_VIP' && c.onboardingCallStatus !== 'COMPLETADA'
      );
    } else if (
      filter === 'PENDIENTE' ||
      filter === 'NO_CONTESTO' ||
      filter === 'REAGENDAR' ||
      filter === 'COMPLETADA'
    ) {
      clients = clients.filter((c) => c.onboardingCallStatus === filter);
    }

    return reply.code(200).send({
      advisor,
      clients,
      quickObjections: QUICK_OBJECTION_PROMPTS,
    });
  });

  // Generar o recuperar Speech personalizado según la ficha completada
  app.post(
    '/api/advisor/clients/:userId/speech',
    async (req: FastifyRequest, reply: FastifyReply) => {
      const advisor = await requireAdvisorSession(req, reply, options);
      if (!advisor) return;

      const params = req.params as { userId: string };
      const parsed = speechRequestSchema.safeParse(extractJsonBody(req) ?? {});
      const forceRegenerate = parsed.success ? parsed.data.forceRegenerate : false;

      const client = await options.advisorStore.getClientForAdvisor(params.userId);
      if (!client) {
        return reply.code(404).send({ error: 'Cliente no encontrado.' });
      }

      const callMode = resolveCallMode(client);
      if (!forceRegenerate && client.onboardingSpeechCache && callMode !== 'RED_ALERT') {
        return reply.code(200).send({
          ok: true,
          callMode,
          speech: client.onboardingSpeechCache,
          source: 'CACHE',
          updatedAt: client.onboardingSpeechUpdatedAt,
        });
      }

      const generated = await generateOnboardingCallSpeech({
        client,
        skillLoader: options.skillLoader,
        llmClient: options.llmClient,
      });

      await options.advisorStore
        .saveOnboardingSpeech(client.userId, generated.speech)
        .catch(() => undefined);

      return reply.code(200).send({
        ok: true,
        callMode: generated.callMode,
        speech: generated.speech,
        source: generated.source,
        updatedAt: new Date().toISOString(),
      });
    }
  );

  // Copiloto IA en vivo durante la llamada (respuestas modo teleprompter)
  app.post(
    '/api/advisor/clients/:userId/copilot',
    async (req: FastifyRequest, reply: FastifyReply) => {
      const advisor = await requireAdvisorSession(req, reply, options);
      if (!advisor) return;

      const params = req.params as { userId: string };
      const parsed = copilotQuestionSchema.safeParse(extractJsonBody(req));
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Pregunta inválida.' });
      }

      const client = await options.advisorStore.getClientForAdvisor(params.userId);
      if (!client) {
        return reply.code(404).send({ error: 'Cliente no encontrado.' });
      }

      const result = await answerLiveCallQuestion({
        client,
        question: parsed.data.question,
        skillLoader: options.skillLoader,
        llmClient: options.llmClient,
      });

      return reply.code(200).send({
        ok: true,
        answer: result.answer,
        source: result.source,
      });
    }
  );

  // Guardar resultado de la llamada y notas operativas (también visibles para el bot de WhatsApp)
  app.patch(
    '/api/advisor/clients/:userId/call-status',
    async (req: FastifyRequest, reply: FastifyReply) => {
      const advisor = await requireAdvisorSession(req, reply, options);
      if (!advisor) return;

      const params = req.params as { userId: string };
      const parsed = callOutcomeSchema.safeParse(extractJsonBody(req));
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Estado de llamada inválido.' });
      }

      const client = await options.advisorStore.getClientForAdvisor(params.userId);
      if (!client) {
        return reply.code(404).send({ error: 'Cliente no encontrado.' });
      }

      await options.advisorStore.updateOnboardingCallOutcome(client.userId, {
        status: parsed.data.status as OnboardingCallStatus,
        notes: parsed.data.notes ?? null,
        advisorId: advisor.id,
        advisorName: advisor.fullName,
      });

      if (options.onAdvisorAudit) {
        await options
          .onAdvisorAudit(client.userId, 'ADVISOR_CALL_UPDATED', {
            advisorId: advisor.id,
            advisorName: advisor.fullName,
            status: parsed.data.status,
          })
          .catch(() => undefined);
      }

      return reply.code(200).send({
        ok: true,
        status: parsed.data.status,
        notes: parsed.data.notes ?? null,
        advisorName: advisor.fullName,
        callAt: new Date().toISOString(),
      });
    }
  );

  // ============================================================================
  // CHAT DE SOPORTE PARA ASESORAS (leer consultas, sugerir IA y responder)
  // ============================================================================
  app.get('/api/advisor/support/threads', async (req: FastifyRequest, reply: FastifyReply) => {
    const advisor = await requireAdvisorSession(req, reply, options);
    if (!advisor) return;
    if (!options.supportChatStore) {
      return reply.code(200).send({ threads: [] });
    }
    try {
      const threads = await options.supportChatStore.listThreadsForAdmin();
      return reply.code(200).send({ threads });
    } catch {
      return reply.code(200).send({ threads: [] });
    }
  });

  app.get(
    '/api/advisor/support/threads/:userId',
    async (req: FastifyRequest, reply: FastifyReply) => {
      const advisor = await requireAdvisorSession(req, reply, options);
      if (!advisor) return;
      if (!options.supportChatStore) {
        return reply.code(200).send({ messages: [], context: null });
      }
      const params = req.params as { userId: string };
      try {
        const [messages, client] = await Promise.all([
          options.supportChatStore.getThreadMessagesForAdmin(params.userId),
          options.advisorStore.getClientForAdvisor(params.userId),
        ]);
        await options.supportChatStore.markUserMessagesReadByAdmin(params.userId);
        return reply.code(200).send({
          messages,
          context: client
            ? {
                fullName: client.fullName,
                status: client.status,
                trafficLight: client.trafficLight,
                planType: client.planType,
                subscriptionStatus: client.subscriptionStatus,
                inactiveDays: client.inactiveDays,
                neverChatted: client.neverChatted,
                currentGoals: client.currentGoals,
                cookingMode: client.cookingMode,
                baselineConditions: client.baselineConditions,
                conversationSummary: client.conversationSummary,
                aiIntakeSummary: client.aiIntakeSummary,
                learningProgress: client.learningProgress ?? null,
              }
            : null,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error cargando conversación.';
        return reply.code(500).send({ error: msg });
      }
    }
  );

  app.post(
    '/api/advisor/support/threads/:userId/reply',
    async (req: FastifyRequest, reply: FastifyReply) => {
      const advisor = await requireAdvisorSession(req, reply, options);
      if (!advisor) return;
      if (!options.supportChatStore) {
        return reply.code(503).send({ error: 'Chat de soporte no disponible.' });
      }

      const params = req.params as { userId: string };
      const parsed = supportReplySchema.safeParse(extractJsonBody(req));
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: parsed.error.issues[0]?.message ?? 'Respuesta inválida.' });
      }

      const client = await options.advisorStore.getClientForAdvisor(params.userId);
      if (!client) {
        return reply.code(404).send({ error: 'Usuario no encontrado.' });
      }

      try {
        const saved = await options.supportChatStore.sendAdminReply(
          params.userId,
          parsed.data.message
        );
        if (options.onAdvisorAudit) {
          await options
            .onAdvisorAudit(params.userId, 'ADVISOR_SUPPORT_REPLY', {
              advisorId: advisor.id,
              advisorName: advisor.fullName,
              messageId: saved.id,
            })
            .catch(() => undefined);
        }
        return reply.code(201).send({ ok: true, message: saved });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'No se pudo enviar la respuesta.';
        return reply.code(500).send({ error: msg });
      }
    }
  );

  app.post(
    '/api/advisor/support/threads/:userId/suggest',
    async (req: FastifyRequest, reply: FastifyReply) => {
      const advisor = await requireAdvisorSession(req, reply, options);
      if (!advisor) return;

      const params = req.params as { userId: string };
      const client = await options.advisorStore.getClientForAdvisor(params.userId);
      if (!client) {
        return reply.code(404).send({ error: 'Usuario no encontrado.' });
      }

      const recentSupportMessages = options.supportChatStore
        ? await options.supportChatStore.getThreadMessagesForAdmin(params.userId)
        : [];

      const result = await generateAdminMessageSuggestion({
        mode: 'SUPPORT',
        context: {
          fullName: client.fullName,
          status: client.status,
          trafficLight: client.trafficLight,
          planType: client.planType,
          subscriptionStatus: client.subscriptionStatus,
          inactiveDays: client.inactiveDays,
          neverChatted: client.neverChatted,
          currentGoals: client.currentGoals,
          cookingMode: client.cookingMode,
          baselineConditions: client.baselineConditions,
          conversationSummary: client.conversationSummary,
          aiIntakeSummary: client.aiIntakeSummary,
        },
        recentSupportMessages,
        llmClient: options.llmClient,
      });

      return reply.code(200).send({
        ok: true,
        suggestion: result.suggestion,
        source: result.source,
      });
    }
  );
}
