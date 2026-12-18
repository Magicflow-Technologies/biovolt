-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0015
-- Checklist de conceptos educativos dominados por cada usuario (6 pilares)
-- Preparado para evitar repeticiones y para vincular audios pregrabados futuros
-- ============================================================================

SET search_path TO biovolt_bd, public;

ALTER TABLE biovolt_bd.biological_profiles
  ADD COLUMN IF NOT EXISTS learning_checklist JSONB NOT NULL DEFAULT '{}'::jsonb;
