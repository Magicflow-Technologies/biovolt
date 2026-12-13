-- ============================================================================
-- Migración 0004: Métricas de progreso (peso, cintura, sueño, nivel) y
--                 memoria de largo plazo del hilo conversacional.
-- Schema: biovolt_bd
-- ============================================================================

-- 1. Nuevas columnas de métricas actuales y memoria viva en biological_profiles
ALTER TABLE biovolt_bd.biological_profiles
  ADD COLUMN IF NOT EXISTS weight_kg NUMERIC(5,2)
    CHECK (weight_kg IS NULL OR (weight_kg > 1 AND weight_kg < 350)),
  ADD COLUMN IF NOT EXISTS waist_reference TEXT,
  ADD COLUMN IF NOT EXISTS diet_intensity TEXT
    CHECK (diet_intensity IS NULL OR diet_intensity IN ('ESTRICTO', 'MODERADO', 'LEVE')),
  ADD COLUMN IF NOT EXISTS work_routine TEXT
    CHECK (work_routine IS NULL OR work_routine IN ('OFICINA', 'CALLE_OBRA', 'MIXTO')),
  ADD COLUMN IF NOT EXISTS sleep_quality_score SMALLINT
    CHECK (sleep_quality_score IS NULL OR (sleep_quality_score >= 1 AND sleep_quality_score <= 5)),
  ADD COLUMN IF NOT EXISTS wakes_up_3am BOOLEAN,
  ADD COLUMN IF NOT EXISTS afternoon_energy_score SMALLINT
    CHECK (afternoon_energy_score IS NULL OR (afternoon_energy_score >= 1 AND afternoon_energy_score <= 5)),
  ADD COLUMN IF NOT EXISTS conversation_summary TEXT;

-- 2. Historial evolutivo de métricas (Día 1, Mes 1, Mes 2, Mes 4...)
CREATE TABLE IF NOT EXISTS biovolt_bd.user_metrics_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES biovolt_bd.users (id) ON DELETE CASCADE,
  weight_kg NUMERIC(5,2) CHECK (weight_kg IS NULL OR (weight_kg > 1 AND weight_kg < 350)),
  waist_reference TEXT,
  sleep_quality_score SMALLINT
    CHECK (sleep_quality_score IS NULL OR (sleep_quality_score >= 1 AND sleep_quality_score <= 5)),
  wakes_up_3am BOOLEAN,
  afternoon_energy_score SMALLINT
    CHECK (afternoon_energy_score IS NULL OR (afternoon_energy_score >= 1 AND afternoon_energy_score <= 5)),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_metrics_history_user_date
  ON biovolt_bd.user_metrics_history (user_id, recorded_at DESC);

-- 3. Permisos y RLS
GRANT ALL ON biovolt_bd.user_metrics_history TO service_role;
GRANT SELECT ON biovolt_bd.user_metrics_history TO authenticated;
REVOKE ALL ON biovolt_bd.user_metrics_history FROM anon;

ALTER TABLE biovolt_bd.user_metrics_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_all_user_metrics_history" ON biovolt_bd.user_metrics_history;
CREATE POLICY "service_role_all_user_metrics_history"
  ON biovolt_bd.user_metrics_history FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "authenticated_read_own_metrics_history" ON biovolt_bd.user_metrics_history;
CREATE POLICY "authenticated_read_own_metrics_history"
  ON biovolt_bd.user_metrics_history FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
