import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  NormalizedWhatsAppMessage,
  WhatsAppProvider,
  WhatsAppTemplatePayload,
} from '../types.js';

export interface MetaCloudConfig {
  appSecret: string;
  accessToken: string;
  phoneNumberId: string;
  apiVersion: string;
}

interface MetaWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        contacts?: Array<{
          wa_id?: string;
          profile?: { name?: string };
        }>;
        messages?: Array<{
          id?: string;
          from?: string;
          timestamp?: string;
          type?: string;
          text?: { body?: string };
          audio?: { id?: string; mime_type?: string };
          image?: { id?: string; mime_type?: string; caption?: string };
          document?: { id?: string; mime_type?: string; caption?: string; filename?: string };
        }>;
      };
    }>;
  }>;
}

export class MetaCloudWhatsAppProvider implements WhatsAppProvider {
  readonly name = 'meta' as const;

  constructor(private readonly config: MetaCloudConfig) {}

  verifyWebhookSignature(
    rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>
  ): boolean {
    const signatureHeader = headers['x-hub-signature-256'];
    const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
    if (!signature || !signature.startsWith('sha256=')) {
      return false;
    }

    const expectedHex = createHmac('sha256', this.config.appSecret)
      .update(rawBody)
      .digest('hex');
    const providedHex = signature.slice('sha256='.length);

    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const providedBuf = Buffer.from(providedHex, 'hex');

    if (expectedBuf.length !== providedBuf.length) {
      return false;
    }

    return timingSafeEqual(expectedBuf, providedBuf);
  }

  parseIncomingWebhook(payload: unknown): NormalizedWhatsAppMessage[] {
    const body = payload as MetaWebhookPayload;
    const results: NormalizedWhatsAppMessage[] = [];

    for (const entry of body?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (!value?.messages) continue;

        const contactNameByWaId = new Map<string, string>();
        for (const contact of value.contacts ?? []) {
          if (contact.wa_id && contact.profile?.name) {
            contactNameByWaId.set(contact.wa_id, contact.profile.name);
          }
        }

        for (const msg of value.messages) {
          if (!msg.id || !msg.from) continue;

          const phoneNumber = msg.from;
          const fullName = contactNameByWaId.get(phoneNumber);
          const timestampMs = msg.timestamp ? Number(msg.timestamp) * 1000 : Date.now();

          if (msg.type === 'text' && msg.text?.body) {
            results.push({
              waMessageId: msg.id,
              phoneNumber,
              fullName,
              kind: 'text',
              text: msg.text.body.trim(),
              timestampMs,
            });
          } else if (msg.type === 'audio' && msg.audio?.id) {
            results.push({
              waMessageId: msg.id,
              phoneNumber,
              fullName,
              kind: 'audio',
              text: '',
              mediaIdOrUrl: msg.audio.id,
              mimeType: msg.audio.mime_type ?? 'audio/ogg',
              timestampMs,
            });
          } else if (msg.type === 'image' && msg.image?.id) {
            results.push({
              waMessageId: msg.id,
              phoneNumber,
              fullName,
              kind: 'image',
              text: msg.image.caption?.trim() ?? 'Te envío una imagen de mi examen médico.',
              mediaIdOrUrl: msg.image.id,
              mimeType: msg.image.mime_type ?? 'image/jpeg',
              timestampMs,
            });
          } else if (msg.type === 'document' && msg.document?.id) {
            results.push({
              waMessageId: msg.id,
              phoneNumber,
              fullName,
              kind: 'document',
              text: msg.document.caption?.trim() ?? 'Te envío el PDF de mis análisis.',
              mediaIdOrUrl: msg.document.id,
              mimeType: msg.document.mime_type ?? 'application/pdf',
              timestampMs,
            });
          }
        }
      }
    }

    return results;
  }

  /**
   * Descarga media de Meta Graph API directamente a un Buffer en RAM (nunca toca disco).
   */
  async downloadToMemoryBuffer(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const metadataUrl = `https://graph.facebook.com/${this.config.apiVersion}/${mediaId}`;
    const metaRes = await fetch(metadataUrl, {
      headers: { Authorization: `Bearer ${this.config.accessToken}` },
    });

    if (!metaRes.ok) {
      throw new Error(`Error consultando metadata de media Meta (${metaRes.status})`);
    }

    const metaJson = (await metaRes.json()) as { url?: string; mime_type?: string };
    if (!metaJson.url) {
      throw new Error('Meta Graph API no devolvió URL de descarga temporal.');
    }

    const binRes = await fetch(metaJson.url, {
      headers: { Authorization: `Bearer ${this.config.accessToken}` },
    });

    if (!binRes.ok) {
      throw new Error(`Error descargando binario de media Meta (${binRes.status})`);
    }

    const arrayBuffer = await binRes.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType: metaJson.mime_type ?? binRes.headers.get('content-type') ?? 'application/octet-stream',
    };
  }

  async sendTextMessage(toPhoneNumber: string, text: string): Promise<void> {
    if (!text.trim()) return;

    const url = `https://graph.facebook.com/${this.config.apiVersion}/${this.config.phoneNumberId}/messages`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toPhoneNumber,
        type: 'text',
        text: { preview_url: false, body: text },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Error enviando mensaje WhatsApp Meta (${res.status}): ${errBody}`);
    }
  }

  async sendTemplateMessage(
    toPhoneNumber: string,
    template: WhatsAppTemplatePayload
  ): Promise<void> {
    if (!template.templateName.trim()) return;

    const url = `https://graph.facebook.com/${this.config.apiVersion}/${this.config.phoneNumberId}/messages`;
    const components =
      template.bodyParams.length > 0
        ? [
            {
              type: 'body',
              parameters: template.bodyParams.map((value) => ({
                type: 'text',
                text: value,
              })),
            },
          ]
        : [];

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.config.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: toPhoneNumber,
        type: 'template',
        template: {
          name: template.templateName.trim(),
          language: { code: template.languageCode || 'es' },
          components,
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(
        `Error enviando plantilla WhatsApp Meta (${template.templateName}, ${res.status}): ${errBody}`
      );
    }
  }
}
