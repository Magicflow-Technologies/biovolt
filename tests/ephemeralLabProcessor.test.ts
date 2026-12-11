import { describe, expect, it } from 'vitest';
import {
  EphemeralLabProcessor,
  type DocumentTextExtractor,
} from '../src/agent/ephemeralLabProcessor/ephemeralLabProcessor.js';
import type { JsonClassifierClient } from '../src/agent/router/semanticRouter.js';

describe('Procesador Efímero de Exámenes Clínicos (RAM-Only)', () => {
  it('purga el Buffer en RAM con ceros en bloque finally tras lectura exitosa', async () => {
    const sensitiveBuffer = Buffer.from('DNI: 12345678 | Creatinina: 1.8 mg/dL | TG: 240 mg/dL', 'utf-8');
    const originalNonZero = sensitiveBuffer.some((b) => b !== 0);
    expect(originalNonZero).toBe(true);

    const mockExtractor: DocumentTextExtractor = {
      async extractTextFromBuffer(buf) {
        return buf.toString('utf-8');
      },
    };

    const mockLlm: JsonClassifierClient = {
      async classifyJson() {
        return JSON.stringify({
          educational_summary: 'Triglicéridos y creatinina fuera de rango de referencia.',
          proposed_lab_flags: ['FLAG_TG_HIGH', 'FLAG_RENAL_ALERT'],
          unknown_biomarkers: [
            {
              normalized_key: 'homocisteina',
              suggested_name: 'Homocisteína',
              context_hint: 'cardiovascular',
            },
          ],
        });
      },
    };

    const processor = new EphemeralLabProcessor(mockExtractor, mockLlm);
    const result = await processor.processBuffer(sensitiveBuffer, 'text/plain');

    expect(result.memoryPurged).toBe(true);
    expect(result.proposedLabFlags).toEqual(['FLAG_TG_HIGH', 'FLAG_RENAL_ALERT']);
    expect(result.suggestedUnknownCategories).toHaveLength(1);

    // Verificación estricta de purga en RAM: todos los bytes del Buffer deben ser 0
    const allZeroes = sensitiveBuffer.every((byte) => byte === 0);
    expect(allZeroes).toBe(true);
  });

  it('purga el Buffer en RAM incluso cuando el extractor o LLM lanzan una excepción', async () => {
    const sensitiveBuffer = Buffer.from('PDF BINARIO CONFIDENCIAL DE LABORATORIO', 'utf-8');

    const failingExtractor: DocumentTextExtractor = {
      async extractTextFromBuffer() {
        throw new Error('Fallo simulado de OCR/PDF');
      },
    };

    const mockLlm: JsonClassifierClient = {
      async classifyJson() {
        return '{}';
      },
    };

    const processor = new EphemeralLabProcessor(failingExtractor, mockLlm);

    await expect(
      processor.processBuffer(sensitiveBuffer, 'application/pdf')
    ).rejects.toThrow('Fallo simulado de OCR/PDF');

    // Incluso tras la excepción, `finally` debe haber sobrescrito toda la memoria con ceros
    expect(sensitiveBuffer.every((byte) => byte === 0)).toBe(true);
  });
});
