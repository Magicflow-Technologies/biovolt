import type {
  NormalizedWhatsAppMessage,
  WhatsAppProvider,
  WhatsAppTemplatePayload,
} from '../types.js';

export interface EvolutionConfig {
  apiUrl: string;
  apiKey: string;
  instanceName: string;
  webhookSecret: string;
}

interface EvolutionWebhookPayload {
  event?: string;
  data?: {
    key?: { id?: string; remoteJid?: string; fromMe?: boolean };
    pushName?: string;
    messageTimestamp?: number;
    message?: {
      conversation?: string;
      extendedTextMessage?: { text?: string };
      imageMessage?: { url?: string; mimetype?: string; caption?: string };
      documentMessage?: { url?: string; mimetype?: string; caption?: string };
      audioMessage?: { url?: string; mimetype?: string };
    };
  };
}

export class EvolutionWhatsAppProvider implements WhatsAppProvider {
  readonly name = 'evolution' as const;

  constructor(private readonly config: EvolutionConfig) {}

  verifyWebhookSignature(
    _rawBody: Buffer,
    headers: Record<string, string | string[] | undefined>
  ): boolean {
    if (!this.config.webhookSecret) {
      return true;
    }
    const secretHeader = headers['x-webhook-secret'] ?? headers['apikey'];
    const provided = Array.isArray(secretHeader) ? secretHeader[0] : secretHeader;
    return provided === this.config.webhookSecret;
  }

  parseIncomingWebhook(payload: unknown): NormalizedWhatsAppMessage[] {
    const body = payload as EvolutionWebhookPayload;
    const data = body?.data;
    if (!data?.key?.id || !data.key.remoteJid || data.key.fromMe) {
      return [];
    }

    const phoneNumber = data.key.remoteJid.replace(/@s\.whatsapp\.net$/i, '');
    const msg = data.message;
    if (!msg) return [];

    const timestampMs = data.messageTimestamp ? data.messageTimestamp * 1000 : Date.now();
    const textBody = msg.conversation ?? msg.extendedTextMessage?.text;

    if (textBody) {
      return [
        {
          waMessageId: data.key.id,
          phoneNumber,
          fullName: data.pushName,
          kind: 'text',
          text: textBody.trim(),
          timestampMs,
        },
      ];
    }

    if (msg.audioMessage?.url) {
      return [
        {
          waMessageId: data.key.id,
          phoneNumber,
          fullName: data.pushName,
          kind: 'audio',
          text: '',
          mediaIdOrUrl: msg.audioMessage.url,
          mimeType: msg.audioMessage.mimetype ?? 'audio/ogg',
          timestampMs,
        },
      ];
    }

    if (msg.imageMessage?.url) {
      return [
        {
          waMessageId: data.key.id,
          phoneNumber,
          fullName: data.pushName,
          kind: 'image',
          text: msg.imageMessage.caption?.trim() ?? 'Te envío una imagen de mi examen médico.',
          mediaIdOrUrl: msg.imageMessage.url,
          mimeType: msg.imageMessage.mimetype ?? 'image/jpeg',
          timestampMs,
        },
      ];
    }

    if (msg.documentMessage?.url) {
      return [
        {
          waMessageId: data.key.id,
          phoneNumber,
          fullName: data.pushName,
          kind: 'document',
          text: msg.documentMessage.caption?.trim() ?? 'Te envío el PDF de mis análisis.',
          mediaIdOrUrl: msg.documentMessage.url,
          mimeType: msg.documentMessage.mimetype ?? 'application/pdf',
          timestampMs,
        },
      ];
    }

    return [];
  }

  async downloadToMemoryBuffer(mediaUrl: string): Promise<{ buffer: Buffer; mimeType: string }> {
    const res = await fetch(mediaUrl, {
      headers: { apikey: this.config.apiKey },
    });
    if (!res.ok) {
      throw new Error(`Error descargando media desde Evolution API (${res.status})`);
    }
    const arrayBuffer = await res.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType: res.headers.get('content-type') ?? 'application/octet-stream',
    };
  }

  async sendTextMessage(toPhoneNumber: string, text: string): Promise<void> {
    if (!text.trim()) return;

    const url = `${this.config.apiUrl.replace(/\/$/, '')}/message/sendText/${this.config.instanceName}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: this.config.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        number: toPhoneNumber,
        text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Error enviando mensaje Evolution API (${res.status}): ${errBody}`);
    }
  }

  async sendTemplateMessage(
    toPhoneNumber: string,
    template: WhatsAppTemplatePayload
  ): Promise<void> {
    const summary = template.bodyParams.join(' · ');
    await this.sendTextMessage(
      toPhoneNumber,
      summary || `Notificación BioVolt (${template.templateName})`
    );
  }
}
