export interface WhiteLabelValidationResult {
  valid: boolean;
  violations: string[];
  sanitizedText: string;
}

interface ForbiddenBrandRule {
  id: string;
  pattern: RegExp;
  replacement: string;
}

/**
 * Reglas de 100 % Marca Blanca:
 * Impide que el agente mencione autores/escuelas de terceros, marcas comerciales
 * propietarias ajenas o detalles internos del motor/arquitectura.
 */
const FORBIDDEN_WHITE_LABEL_RULES: readonly ForbiddenBrandRule[] = [
  {
    id: 'third_party_author_frank_suarez',
    pattern: /\b(frank\s+su[aá]rez|metabolismo\s*tv|naturalslim)\b/gi,
    replacement: 'nuestro enfoque metabólico',
  },
  {
    id: 'third_party_author_la_rosa',
    pattern: /\b(dr\.?\s*la\s+rosa|doctor\s+la\s+rosa|sebasti[aá]n\s+la\s+rosa)\b/gi,
    replacement: 'la evidencia fisiológica',
  },
  {
    id: 'third_party_author_bayter',
    pattern: /\b(dr\.?\s*bayter|doctor\s+bayter|jorge\s+bayter|dieta\s+keto\s+perfecta)\b/gi,
    replacement: 'nuestro enfoque de alimentación real',
  },
  {
    id: 'third_party_author_ludwig_johnson',
    pattern: /\b(ludwig\s+johnson|dr\.?\s*johnson)\b/gi,
    replacement: 'la fisiología clínica',
  },
  {
    id: 'third_party_author_berg_fung',
    pattern: /\b(dr\.?\s*eric\s+berg|dr\.?\s*berg|jason\s+fung|carlos\s+jaramillo|dr\.?\s*jaramillo)\b/gi,
    replacement: 'la literatura fisiológica',
  },
  {
    id: 'third_party_program_brands',
    pattern: /\b(herbalife|omnilife|fuxion|teoma|atkins|dukan|whole30)\b/gi,
    replacement: 'programas comerciales externos',
  },
  {
    id: 'internal_llm_leak',
    pattern: /\b(deepseek|openai|chatgpt|gpt-4|claude|gemini|system\s+prompt|agent\/skills)\b/gi,
    replacement: 'nuestro sistema',
  },
  {
    id: 'internal_skill_filename_leak',
    pattern: /\b0[0-9]-[a-z-]+\.md\b|\b1[01]-[a-z-]+\.md\b/gi,
    replacement: 'nuestra guía interna',
  },
];

export function validateAndSanitizeWhiteLabel(text: string): WhiteLabelValidationResult {
  const violations: string[] = [];
  let sanitized = text;

  for (const rule of FORBIDDEN_WHITE_LABEL_RULES) {
    if (rule.pattern.test(sanitized)) {
      violations.push(rule.id);
      rule.pattern.lastIndex = 0;
      sanitized = sanitized.replace(rule.pattern, rule.replacement);
    }
    rule.pattern.lastIndex = 0;
  }

  return {
    valid: violations.length === 0,
    violations,
    sanitizedText: sanitized,
  };
}
