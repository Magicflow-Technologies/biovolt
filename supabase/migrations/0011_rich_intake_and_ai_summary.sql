-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0011
-- Formulario completo (3 pasos) + Resumen estratégico IA de ingreso (ai_intake_summary)
-- ============================================================================

SET search_path TO biovolt_bd, public;

ALTER TABLE biovolt_bd.biological_profiles
  ADD COLUMN IF NOT EXISTS birth_date DATE,
  ADD COLUMN IF NOT EXISTS height_cm SMALLINT CHECK (height_cm BETWEEN 50 AND 250),
  ADD COLUMN IF NOT EXISTS bmi NUMERIC(4,1),
  ADD COLUMN IF NOT EXISTS available_cooking_time TEXT
    CHECK (available_cooking_time IN ('MENOS_10_MIN', '15_20_MIN', 'CON_TIEMPO')),
  ADD COLUMN IF NOT EXISTS breakfast_habit TEXT
    CHECK (breakfast_habit IN ('EN_CASA', 'EN_CALLE', 'NO_DESAYUNA')),
  ADD COLUMN IF NOT EXISTS daily_water_intake TEXT
    CHECK (daily_water_intake IN ('MENOS_3_VASOS', '4_A_6_VASOS', 'MAS_DE_2L')),
  ADD COLUMN IF NOT EXISTS meals_per_day SMALLINT CHECK (meals_per_day BETWEEN 1 AND 8),
  ADD COLUMN IF NOT EXISTS meal_schedule TEXT,
  ADD COLUMN IF NOT EXISTS prior_diet_experience TEXT
    CHECK (prior_diet_experience IN ('NUEVO_FASE_1', '2_A_4_SEMANAS', 'MAS_DE_1_MES_FASE_2')),
  ADD COLUMN IF NOT EXISTS other_conditions_text TEXT,
  ADD COLUMN IF NOT EXISTS ai_intake_summary TEXT;
