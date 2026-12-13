import OpenAI from 'openai';
import type { MediaBufferFetcher } from '../agent/ephemeralLabProcessor/ephemeralLabProcessor.js';

export interface VoiceTranscriber {
  transcribeEphemeralAudio(
    fetcher: MediaBufferFetcher,
    mediaIdOrUrl: string
  ): Promise<string>;
}

/**
 * Transcriptor efímero en RAM vía Whisper API (nunca escribe el audio en disco).
 */
export class WhisperMemoryVoiceTranscriber implements VoiceTranscriber {
  private readonly client: OpenAI | null;
  private readonly model: string;

  constructor(options: { apiKey: string; baseURL: string; model: string }) {
    this.model = options.model;
    this.client = options.apiKey
      ? new OpenAI({ apiKey: options.apiKey, baseURL: options.baseURL })
      : null;
  }

  async transcribeEphemeralAudio(
    fetcher: MediaBufferFetcher,
    mediaIdOrUrl: string
  ): Promise<string> {
    if (!this.client) {
      return '[Nota de voz recibida, pero la transcripción automática no está configurada todavía. Por favor, cuéntame por texto cómo puedo ayudarte.]';
    }

    let audioBuffer: Buffer | null = null;
    let audioBytes: Uint8Array<ArrayBuffer> | null = null;
    try {
      const { buffer, mimeType } = await fetcher.downloadToMemoryBuffer(mediaIdOrUrl);
      audioBuffer = buffer;

      const cleanMime = mimeType.split(';')[0]?.trim().toLowerCase() || 'audio/ogg';
      const extension = cleanMime.includes('mpeg')
        ? 'mp3'
        : cleanMime.includes('mp4') || cleanMime.includes('m4a')
          ? 'm4a'
          : cleanMime.includes('wav')
            ? 'wav'
            : cleanMime.includes('webm')
              ? 'webm'
              : 'ogg';
      const arrayBuf = new ArrayBuffer(buffer.byteLength);
      audioBytes = new Uint8Array(arrayBuf);
      audioBytes.set(buffer);
      const file = new File([audioBytes], `voice-note.${extension}`, { type: cleanMime });

      const transcription = await this.client.audio.transcriptions.create({
        model: this.model,
        file,
        language: 'es',
      });

      return transcription.text?.trim() ?? '';
    } finally {
      if (audioBuffer) {
        audioBuffer.fill(0);
        audioBuffer = null;
      }
      if (audioBytes) {
        audioBytes.fill(0);
        audioBytes = null;
      }
    }
  }
}
