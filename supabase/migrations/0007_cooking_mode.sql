-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0007
-- Modo de cocina en biological_profiles: Olla familiar vs. Cocina separada vs. Menú calle
-- ============================================================================

SET search_path TO biovolt_bd, public;

ALTER TABLE biovolt_bd.biological_profiles
  ADD COLUMN IF NOT EXISTS cooking_mode TEXT
    CHECK (cooking_mode IN ('OLLA_FAMILIAR', 'COCINA_SEPARADA', 'MENU_CALLE'));
