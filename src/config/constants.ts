export const PRIMARY_SKILL_IDS = [
  '00-embudo-cierre',
  '01-linea-base',
  '02-equilibrio-hidroelectrolitico',
  '03-alimentacion-alta-densidad',
  '04-descanso-hepatico-ventanas',
  '05-condiciones-especificas',
  '06-vida-social-y-rescate',
  '07-mantenimiento-y-fuerza',
  '08-escalamiento-y-examenes',
  '09-respaldo-cientifico-y-debates',
] as const;

export const SECONDARY_SKILL_IDS = [
  '10-profundizacion-fisiologica',
  '11-sueno-ritmos-e-insomnio',
] as const;

export type PrimarySkillId = (typeof PRIMARY_SKILL_IDS)[number];
export type SecondarySkillId = (typeof SECONDARY_SKILL_IDS)[number];
export type SkillId = PrimarySkillId | SecondarySkillId;

export const ALL_SKILL_IDS: readonly SkillId[] = [
  ...PRIMARY_SKILL_IDS,
  ...SECONDARY_SKILL_IDS,
];

/**
 * Mapa de compatibilidad de Capa 2: solo pueden invocarse bajo demanda
 * cuando el turno involucra alguno de sus skills primarios compatibles.
 */
export const SECONDARY_SKILL_PARENTS: Record<SecondarySkillId, readonly PrimarySkillId[]> = {
  '10-profundizacion-fisiologica': [
    '02-equilibrio-hidroelectrolitico',
    '03-alimentacion-alta-densidad',
    '04-descanso-hepatico-ventanas',
    '05-condiciones-especificas',
    '06-vida-social-y-rescate',
    '09-respaldo-cientifico-y-debates',
  ],
  '11-sueno-ritmos-e-insomnio': [
    '04-descanso-hepatico-ventanas',
    '05-condiciones-especificas',
    '07-mantenimiento-y-fuerza',
  ],
};

/**
 * Catálogo cerrado 80/20 de 16 códigos estándar de laboratorio.
 */
export const LAB_FLAG_CODES = [
  'FLAG_GLU_HIGH',
  'FLAG_GLU_CRITICAL',
  'FLAG_HBA1C_HIGH',
  'FLAG_TG_HIGH',
  'FLAG_HDL_LOW',
  'FLAG_LDL_HIGH',
  'FLAG_ALT_AST_HIGH',
  'FLAG_GGT_HIGH',
  'FLAG_URIC_HIGH',
  'FLAG_RENAL_ALERT',
  'FLAG_BP_HIGH',
  'FLAG_THYROID_HYPO',
  'FLAG_THYROID_HYPER',
  'FLAG_ANEMIA_LOW',
  'FLAG_VITD_LOW',
  'FLAG_CRP_HIGH',
] as const;

export type LabFlagCode = (typeof LAB_FLAG_CODES)[number];

/**
 * Alias defensivos para normalizar códigos si el LLM referencia nombres
 * alternativos presentes en el texto de los skills.
 */
export const LAB_FLAG_ALIASES: Record<string, LabFlagCode> = {
  FLAG_LIVER_ENZYMES_HIGH: 'FLAG_ALT_AST_HIGH',
  FLAG_ANEMIA_IRON_LOW: 'FLAG_ANEMIA_LOW',
  FLAG_VITD_B12_LOW: 'FLAG_VITD_LOW',
  FLAG_INFLAMMATION_HIGH: 'FLAG_CRP_HIGH',
};

export function normalizeLabFlagCode(rawCode: string): LabFlagCode | null {
  const upper = rawCode.trim().toUpperCase();
  if ((LAB_FLAG_CODES as readonly string[]).includes(upper)) {
    return upper as LabFlagCode;
  }
  return LAB_FLAG_ALIASES[upper] ?? null;
}

export const STANDARD_BASELINE_CONDITIONS = [
  'gastritis',
  'biopsia_gastrica_reciente',
  'helicobacter_pylori',
  'reflujo',
  'colitis',
  'colon_irritable',
  'estrenimiento_cronico',
  'hemorroides',
  'calculos_vesicula',
  'sin_vesicula',
  'sin_apendice',
  'higado_graso',
  'hipertension',
  'diabetes_medicada',
  'prediabetes',
  'enfermedad_renal',
  'embarazo_lactancia',
  'menopausia',
  'hipotiroidismo',
  'hipertiroidismo',
  'estres_cronico_insomnio',
  'trasplante_inmunosupresores',
  'trastorno_alimentario',
] as const;

export type BaselineConditionTag = (typeof STANDARD_BASELINE_CONDITIONS)[number];

export const MAX_PRIMARY_SKILLS_PER_TURN = 2;
export const MAX_SECONDARY_SKILLS_PER_TURN = 1;
