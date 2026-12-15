import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  ALL_SKILL_IDS,
  type PrimarySkillId,
  type SecondarySkillId,
  type SkillId,
} from '../../config/constants.js';

export interface LoadedKnowledgeBase {
  instructions: string;
  skills: ReadonlyMap<SkillId, string>;
}

/**
 * Cargador determinista de la base de conocimiento Markdown completa en RAM.
 * CERO RAG vectorial, CERO embeddings, CERO troceado: cada protocolo se inyecta íntegro.
 */
export class SkillLoader {
  private instructionsContent: string | null = null;
  private internationalAdaptationContent: string | null = null;
  private readonly skillsMap = new Map<SkillId, string>();
  private loaded = false;

  constructor(private readonly agentDir: string) {}

  async loadAll(): Promise<LoadedKnowledgeBase> {
    const instructionsPath = path.join(this.agentDir, 'instructions.md');
    const instructions = await readFile(instructionsPath, 'utf-8');
    if (!instructions.trim()) {
      throw new Error(`El archivo obligatorio ${instructionsPath} está vacío.`);
    }
    this.instructionsContent = instructions;

    this.skillsMap.clear();
    for (const skillId of ALL_SKILL_IDS) {
      const skillPath = path.join(this.agentDir, 'skills', `${skillId}.md`);
      const content = await readFile(skillPath, 'utf-8');
      if (!content.trim()) {
        throw new Error(`El skill obligatorio ${skillPath} está vacío.`);
      }
      this.skillsMap.set(skillId, content);
    }

    // Skill opcional de adaptación internacional (se anexa solo cuando country != Perú)
    try {
      const intlPath = path.join(this.agentDir, 'skills', '12-adaptacion-internacional.md');
      const intlContent = await readFile(intlPath, 'utf-8');
      this.internationalAdaptationContent = intlContent.trim() ? intlContent : null;
    } catch {
      this.internationalAdaptationContent = null;
    }

    this.loaded = true;
    return {
      instructions: this.instructionsContent,
      skills: this.skillsMap,
    };
  }

  ensureLoaded(): void {
    if (!this.loaded || this.instructionsContent === null) {
      throw new Error('SkillLoader no ha sido inicializado. Ejecuta loadAll() al arrancar.');
    }
  }

  getInstructions(): string {
    this.ensureLoaded();
    return this.instructionsContent!;
  }

  getSkill(skillId: SkillId): string {
    this.ensureLoaded();
    const content = this.skillsMap.get(skillId);
    if (!content) {
      throw new Error(`Skill no encontrado en memoria: ${skillId}`);
    }
    return content;
  }

  /**
   * Devuelve el bloque estático cacheable ordenado determinísticamente
   * (Capa 0 + Capa 1 ordenada + Capa 2 ordenada) para maximizar DeepSeek Context Caching.
   */
  getStaticPromptBundle(
    primarySkills: readonly PrimarySkillId[],
    secondarySkills: readonly SecondarySkillId[],
    options?: { includeInternationalAdaptation?: boolean }
  ): {
    orderedPrimary: PrimarySkillId[];
    orderedSecondary: SecondarySkillId[];
    staticSystemContent: string;
  } {
    this.ensureLoaded();

    const orderedPrimary = Array.from(new Set(primarySkills)).sort();
    const orderedSecondary = Array.from(new Set(secondarySkills)).sort();

    const sections: string[] = [
      '=== CAPA 0: INSTRUCCIONES MAESTRAS ===',
      this.getInstructions().trim(),
    ];

    for (const skillId of orderedPrimary) {
      sections.push(
        `\n\n=== CAPA 1 — SKILL OPERATIVO: ${skillId}.md ===\n${this.getSkill(skillId).trim()}`
      );
    }

    for (const skillId of orderedSecondary) {
      sections.push(
        `\n\n=== CAPA 2 — SKILL COMPLEMENTARIO BAJO DEMANDA: ${skillId}.md ===\n${this.getSkill(skillId).trim()}`
      );
    }

    if (options?.includeInternationalAdaptation && this.internationalAdaptationContent) {
      sections.push(
        `\n\n=== ADAPTACIÓN CULTURAL Y GASTRONÓMICA INTERNACIONAL ===\n${this.internationalAdaptationContent.trim()}`
      );
    }

    return {
      orderedPrimary,
      orderedSecondary,
      staticSystemContent: sections.join('\n'),
    };
  }
}
