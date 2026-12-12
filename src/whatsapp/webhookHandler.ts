import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AgentOrchestrator } from '../agent/orchestrator.js';
import type { MediaType } from '../db/types.js';
import { MessageDebouncer, type DebouncedBatch } from './debouncer.js';
import type { WhatsAppProvider } from './types.js';
import { PerUserTurnLock } from './userTurnLock.js';
import type { VoiceTranscriber } from './voiceTranscriber.js';

export interface WebhookHandlerOptions {
  provider: WhatsAppProvider;
  orchestrator: AgentOrchestrator;
  voiceTranscriber: VoiceTranscriber;
  verifyToken: string;
  debounceWindowMs: number;
  logger?: {
    info: (obj: unknown, msg?: string) => void;
    error: (obj: unknown, msg?: string) => void;
  };
}

export function registerWhatsAppWebhookRoutes(
  app: FastifyInstance,
  options: WebhookHandlerOptions
): { debouncer: MessageDebouncer } {
  const userTurnLock = new PerUserTurnLock();
  const debouncer = new MessageDebouncer(options.debounceWindowMs, async (batch) => {
    await userTurnLock.runExclusive(batch.phoneNumber, async () => {
      await processDebouncedBatch(batch, options);
    });
  });

  // Capturar rawBody para verificación criptográfica HMAC-SHA256
  app.addContentTypeParser(
    'application/json',
    { parseAs: 'buffer' },
    (_req, body: Buffer, done) => {
      try {
        const parsed = body.length > 0 ? JSON.parse(body.toString('utf-8')) : {};
        done(null, { parsed, rawBody: body });
      } catch (err) {
        done(err as Error);
      }
    }
  );

  // Verificación inicial de Webhook (Meta Cloud API)
  app.get('/webhook/whatsapp', async (req: FastifyRequest, reply: FastifyReply) => {
    const query = req.query as Record<string, string | undefined>;
    const mode = query['hub.mode'];
    const token = query['hub.verify_token'];
    const challenge = query['hub.challenge'];

    if (mode === 'subscribe' && token === options.verifyToken && challenge) {
      return reply.code(200).type('text/plain').send(challenge);
    }
    return reply.code(403).send({ error: 'Invalid webhook verify token' });
  });

  // Recepción de eventos con verificación de firma y HTTP 200 inmediato
  app.post('/webhook/whatsapp', async (req: FastifyRequest, reply: FastifyReply) => {
    const bodyWrapper = req.body as { parsed: unknown; rawBody: Buffer } | undefined;
    const rawBody = bodyWrapper?.rawBody ?? Buffer.alloc(0);
    const payload = bodyWrapper?.parsed ?? {};

    const validSignature = options.provider.verifyWebhookSignature(rawBody, req.headers);
    if (!validSignature) {
      return reply.code(401).send({ error: 'Invalid webhook signature' });
    }

    const incomingMessages = options.provider.parseIncomingWebhook(payload);

    // Encolar en debouncer asíncrono sin bloquear la respuesta 200 a Meta
    for (const msg of incomingMessages) {
      debouncer.enqueue(msg);
    }

    return reply.code(200).send({ status: 'accepted', queued: incomingMessages.length });
  });

  return { debouncer };
}

async function processDebouncedBatch(
  batch: DebouncedBatch,
  options: WebhookHandlerOptions
): Promise<void> {
  try {
    const textParts: string[] = [];
    let clinicalMediaMsg = batch.messages.find(
      (m) => (m.kind === 'image' || m.kind === 'document') && Boolean(m.mediaIdOrUrl)
    );
    let mediaType: MediaType = 'text';

    for (const msg of batch.messages) {
      if (msg.kind === 'audio' && msg.mediaIdOrUrl) {
        mediaType = 'audio';
        const transcribed = await options.voiceTranscriber.transcribeEphemeralAudio(
          options.provider,
          msg.mediaIdOrUrl
        );
        if (transcribed) {
          textParts.push(transcribed);
        }
      } else if (msg.text) {
        textParts.push(msg.text);
      }
    }

    if (clinicalMediaMsg) {
      mediaType =
        clinicalMediaMsg.kind === 'document' ? 'pdf_lab_ephemeral' : 'image_lab_ephemeral';
    }

    const consolidatedText = textParts.join('\n').trim() || 'Hola';
    const lastMessage = batch.messages[batch.messages.length - 1];

    const turnResult = await options.orchestrator.handleTurn({
      phoneNumber: batch.phoneNumber,
      fullName: batch.fullName,
      messageText: consolidatedText,
      mediaType,
      waMessageId: lastMessage?.waMessageId ?? null,
      clinicalMedia:
        clinicalMediaMsg && clinicalMediaMsg.mediaIdOrUrl
          ? {
              fetcher: options.provider,
              mediaIdOrUrl: clinicalMediaMsg.mediaIdOrUrl,
            }
          : undefined,
    });

    if (turnResult.replyText) {
      await options.provider.sendTextMessage(batch.phoneNumber, turnResult.replyText);
    }

    options.logger?.info(
      {
        phone: batch.phoneNumber,
        primarySkills: turnResult.loadedPrimarySkills,
        secondarySkills: turnResult.loadedSecondarySkills,
        cachedTokens: turnResult.cachedPromptTokens,
        promptTokens: turnResult.promptTokens,
        urgency: turnResult.urgency,
      },
      'Turno WhatsApp procesado correctamente'
    );
  } catch (error) {
    options.logger?.error(
      { err: error, phone: batch.phoneNumber },
      'Error procesando lote debounced de WhatsApp'
    );
  }
}
