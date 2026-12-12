import type { MediaBufferFetcher } from '../agent/ephemeralLabProcessor/ephemeralLabProcessor.js';

export type IncomingMessageKind = 'text' | 'audio' | 'image' | 'document';

export interface NormalizedWhatsAppMessage {
  waMessageId: string;
  phoneNumber: string;
  fullName?: string;
  kind: IncomingMessageKind;
  text: string;
  mediaIdOrUrl?: string;
  mimeType?: string;
  timestampMs: number;
}

export interface WhatsAppTemplatePayload {
  templateName: string;
  languageCode: string;
  bodyParams: string[];
}

export interface WhatsAppProvider extends MediaBufferFetcher {
  readonly name: 'meta' | 'evolution';
  verifyWebhookSignature(rawBody: Buffer, headers: Record<string, string | string[] | undefined>): boolean;
  parseIncomingWebhook(payload: unknown): NormalizedWhatsAppMessage[];
  sendTextMessage(toPhoneNumber: string, text: string): Promise<void>;
  sendTemplateMessage(toPhoneNumber: string, template: WhatsAppTemplatePayload): Promise<void>;
}
