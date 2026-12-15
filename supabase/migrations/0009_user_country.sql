-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0009
-- Soporte internacional: país del usuario en biological_profiles (region_peru solo para Perú)
-- ============================================================================

SET search_path TO biovolt_bd, public;

ALTER TABLE biovolt_bd.biological_profiles
  ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'Perú';
