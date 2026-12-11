import { z } from 'zod';
import { normalizeLabFlagCode, type LabFlagCode } from '../../config/constants.js';
import type { JsonClassifierClient } from '../router/semanticRouter.js';

export interface EphemeralLabExtractionResult {
  educationalSummaryForPrompt: string;
  proposedLabFlags: LabFlagCode[];
  suggestedUnknownCategories: Array<{
    normalizedKey: string;
    suggestedName: string;
    contextHint?: string;
  }>;
  memoryPurged: boolean;
}

export interface MediaBufferFetcher {
  downloadToMemoryBuffer(mediaIdOrUrl: string): Promise<{
    buffer: Buffer;
    mimeType: string;
  }>;
}

export interface DocumentTextExtractor {
  extractTextFromBuffer(buffer: Buffer, mimeType: string): Promise<string>;
}

const labAnalysisSchema = z.object({
  educational_summary: z.string().default(''),
  proposed_lab_flags: z.array(z.string()).default([]),
  unknown_biomarkers: z
    .array(
      z.object({
        normalized_key: z.string(),
        suggested_name: z.string(),
        context_hint: z.string().optional(),
      })
    )
    .default([]),
});

const LAB_EXTRACTOR_SYSTEM_PROMPT = `Eres un analizador educativo efímero de exámenes clínicos (CERO diagnóstico, CERO retención de PII).
Recibes el texto temporal extraído en RAM de un examen médico.
Devuelve EXCLUSIVAMENTE un JSON válido con:
{
  "educational_summary": "Resumen educativo breve SIN incluir DNI, nombre completo ni historia clínica",
  "proposed_lab_flags": ["SOLO códigos válidos del catálogo de 16 códigos"],
  "unknown_biomarkers": [{ "normalized_key": "homocisteina", "suggested_name": "Homocisteína", "context_hint": "metabolico" }]
}
CATÁLOGO VÁLIDO (16 CÓDIGOS ÚNICOS):
FLAG_GLU_HIGH, FLAG_GLU_CRITICAL, FLAG_HBA1C_HIGH, FLAG_TG_HIGH, FLAG_HDL_LOW, FLAG_LDL_HIGH,
FLAG_ALT_AST_HIGH, FLAG_GGT_HIGH, FLAG_URIC_HIGH, FLAG_RENAL_ALERT, FLAG_BP_HIGH,
FLAG_THYROID_HYPO, FLAG_THYROID_HYPER, FLAG_ANEMIA_LOW, FLAG_VITD_LOW, FLAG_CRP_HIGH.
Si un biomarcador alterado no encaja en esos 16 códigos, agrégalo a unknown_biomarkers (sin datos personales).`;

/**
 * Extractor por defecto en RAM (PDF usando pdf-parse; texto plano directo).
 * Nunca escribe archivos temporales en disco.
 */
export class DefaultMemoryTextExtractor implements DocumentTextExtractor {
  async extractTextFromBuffer(buffer: Buffer, mimeType: string): Promise<string> {
    if (mimeType === 'application/pdf') {
      const pdfParseModule = await import('pdf-parse');
      const pdfParse = pdfParseModule.default;
      const parsed = await pdfParse(buffer);
      return parsed.text ?? '';
    }

    if (mimeType.startsWith('text/')) {
      return buffer.toString('utf-8');
    }

    // Para imágenes clínicas (JPG/PNG/WebP), se puede conectar un proveedor OCR/Visión RAM-only.
    // Aquí devolvemos un marcador controlado si no se inyectó un OCR específico.
    throw new Error(
      `Se requiere un extractor OCR/Visión en RAM configurado para mimeType=${mimeType}`
    );
  }
}

/**
 * Procesador Efímero de Exámenes Clínicos (RAM-Only):
 * - Descarga el binario exclusivamente en Buffer en RAM.
 * - Extrae hallazgos educativos y códigos estándar sin diagnosticar.
 * - PURGA garantizada del Buffer en el bloque `finally` (`buffer.fill(0)`), incluso ante errores.
 */
export class EphemeralLabProcessor {
  constructor(
    private readonly extractor: DocumentTextExtractor,
    private readonly llmAnalyzer: JsonClassifierClient
  ) {}

  async processBuffer(
    rawBuffer: Buffer,
    mimeType: string
  ): Promise<EphemeralLabExtractionResult> {
    let extractedText = '';
    let memoryPurged = false;

    try {
      extractedText = await this.extractor.extractTextFromBuffer(rawBuffer, mimeType);
      const safeExcerpt = extractedText.slice(0, 12000);

      const rawJson = await this.llmAnalyzer.classifyJson(
        LAB_EXTRACTOR_SYSTEM_PROMPT,
        safeExcerpt
      );

      const parsed = labAnalysisSchema.parse(JSON.parse(rawJson));
      const validFlags = Array.from(
        new Set(
          parsed.proposed_lab_flags
            .map((code) => normalizeLabFlagCode(code))
            .filter((code): code is LabFlagCode => code !== null)
        )
      );

      return {
        educationalSummaryForPrompt: parsed.educational_summary,
        proposedLabFlags: validFlags,
        suggestedUnknownCategories: parsed.unknown_biomarkers.map((item) => ({
          normalizedKey: item.normalized_key.trim().toLowerCase(),
          suggestedName: item.suggested_name.trim(),
          contextHint: item.context_hint,
        })),
        memoryPurged: true,
      };
    } finally {
      // PURGA GARANTIZADA DE RAM: sobrescribe todos los bytes con ceros antes de liberar
      rawBuffer.fill(0);
      extractedText = '';
      memoryPurged = true;
      void memoryPurged;
    }
  }

  async downloadAndProcess(
    fetcher: MediaBufferFetcher,
    mediaIdOrUrl: string
  ): Promise<EphemeralLabExtractionResult> {
    let bufferRef: Buffer | null = null;
    try {
      const { buffer, mimeType } = await fetcher.downloadToMemoryBuffer(mediaIdOrUrl);
      bufferRef = buffer;
      return await this.processBuffer(buffer, mimeType);
    } finally {
      if (bufferRef) {
        bufferRef.fill(0);
        bufferRef = null;
      }
    }
  }
}
