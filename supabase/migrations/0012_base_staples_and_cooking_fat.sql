-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0012
-- Kit base oficial (manteca de cerdo, sal rosada, limón y palta) + grasa preferida
-- ============================================================================

SET search_path TO biovolt_bd, public;

ALTER TABLE biovolt_bd.biological_profiles
  ADD COLUMN IF NOT EXISTS preferred_cooking_fat TEXT DEFAULT 'MANTECA_CERDO'
    CHECK (preferred_cooking_fat IN ('MANTECA_CERDO', 'ACEITE_COCO', 'ACEITE_OLIVA', 'MANTEQUILLA_REAL')),
  ADD COLUMN IF NOT EXISTS base_staples_status TEXT DEFAULT 'DISPONIBLE'
    CHECK (base_staples_status IN ('DISPONIBLE', 'POR_CONSEGUIR'));
