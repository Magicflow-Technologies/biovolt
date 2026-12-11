import { describe, expect, it, vi } from 'vitest';
import { validateAndSanitizeWhiteLabel } from '../src/agent/guardrails/whiteLabelValidator.js';
import { MessageDebouncer } from '../src/whatsapp/debouncer.js';

describe('100 % Marca Blanca + Message Debouncing (WhatsApp)', () => {
  it('detecta y sanitiza referencias a autores externos, marcas comerciales o fugas internas', () => {
    const leakyOutput =
      'Como explica Frank Suárez en Metabolismo TV y según 02-equilibrio-hidroelectrolitico.md en DeepSeek, puedes mejorar tu hidratación sin usar Herbalife.';

    const result = validateAndSanitizeWhiteLabel(leakyOutput);

    expect(result.valid).toBe(false);
    expect(result.violations.length).toBeGreaterThanOrEqual(4);
    expect(result.sanitizedText).not.toMatch(/frank\s+su[aá]rez/i);
    expect(result.sanitizedText).not.toMatch(/deepseek/i);
    expect(result.sanitizedText).not.toMatch(/herbalife/i);
    expect(result.sanitizedText).not.toMatch(/02-equilibrio-hidroelectrolitico\.md/i);
  });

  it('aprueba respuestas limpias 100 % marca blanca sin alterarlas', () => {
    const cleanOutput =
      'En Perú puedes armar tu plato con pescado azul, palta y verduras salteadas, cuidando cerrar tu cena temprano.';
    const result = validateAndSanitizeWhiteLabel(cleanOutput);

    expect(result.valid).toBe(true);
    expect(result.violations).toEqual([]);
    expect(result.sanitizedText).toBe(cleanOutput);
  });

  it('agrupa 3 mensajes seguidos de WhatsApp en un solo turno consolidado', async () => {
    vi.useFakeTimers();
    const flushedBatches: Array<{ phone: string; text: string; count: number }> = [];

    const debouncer = new MessageDebouncer(4000, async (batch) => {
      flushedBatches.push({
        phone: batch.phoneNumber,
        text: batch.combinedText,
        count: batch.messages.length,
      });
    });

    debouncer.enqueue({
      waMessageId: 'wamid-1',
      phoneNumber: '51987654321',
      kind: 'text',
      text: 'Hola',
      timestampMs: 1000,
    });
    vi.advanceTimersByTime(1500);

    debouncer.enqueue({
      waMessageId: 'wamid-2',
      phoneNumber: '51987654321',
      kind: 'text',
      text: 'Hoy almorcé ceviche',
      timestampMs: 2500,
    });
    vi.advanceTimersByTime(1500);

    debouncer.enqueue({
      waMessageId: 'wamid-3',
      phoneNumber: '51987654321',
      kind: 'text',
      text: '¿Puedo tomar mi suero en la tarde?',
      timestampMs: 4000,
    });

    // Aún no debe dispararse antes de 4 segundos desde el último mensaje
    vi.advanceTimersByTime(3900);
    expect(flushedBatches).toHaveLength(0);

    // Al cumplirse la ventana de 4 s se dispara 1 solo turno consolidado
    await vi.advanceTimersByTimeAsync(200);
    expect(flushedBatches).toHaveLength(1);
    expect(flushedBatches[0]).toEqual({
      phone: '51987654321',
      text: 'Hola\nHoy almorcé ceviche\n¿Puedo tomar mi suero en la tarde?',
      count: 3,
    });

    debouncer.dispose();
    vi.useRealTimers();
  });
});
