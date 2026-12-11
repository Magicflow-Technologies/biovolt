import type { NormalizedWhatsAppMessage } from './types.js';

export interface DebouncedBatch {
  phoneNumber: string;
  fullName?: string;
  messages: NormalizedWhatsAppMessage[];
  combinedText: string;
}

/**
 * Agrupador (Debouncer) de 3 a 5 segundos por número de WhatsApp:
 * Si un usuario envía varios mensajes cortos seguidos, los consolida en un solo turno
 * antes de invocar al Enrutador y a DeepSeek API.
 */
export class MessageDebouncer {
  private readonly buckets = new Map<
    string,
    {
      messages: NormalizedWhatsAppMessage[];
      timer: NodeJS.Timeout;
    }
  >();

  constructor(
    private readonly windowMs: number,
    private readonly onFlush: (batch: DebouncedBatch) => Promise<void>
  ) {}

  enqueue(message: NormalizedWhatsAppMessage): void {
    const key = message.phoneNumber;
    const existing = this.buckets.get(key);

    if (existing) {
      clearTimeout(existing.timer);
      existing.messages.push(message);
      existing.timer = setTimeout(() => {
        void this.flush(key);
      }, this.windowMs);
      return;
    }

    const timer = setTimeout(() => {
      void this.flush(key);
    }, this.windowMs);

    this.buckets.set(key, {
      messages: [message],
      timer,
    });
  }

  async flush(phoneNumber: string): Promise<void> {
    const bucket = this.buckets.get(phoneNumber);
    if (!bucket) return;

    clearTimeout(bucket.timer);
    this.buckets.delete(phoneNumber);

    const combinedText = bucket.messages
      .map((m) => m.text.trim())
      .filter((t) => t.length > 0)
      .join('\n');

    const fullName = bucket.messages.find((m) => Boolean(m.fullName))?.fullName;

    await this.onFlush({
      phoneNumber,
      fullName,
      messages: bucket.messages,
      combinedText,
    });
  }

  dispose(): void {
    for (const bucket of this.buckets.values()) {
      clearTimeout(bucket.timer);
    }
    this.buckets.clear();
  }
}
