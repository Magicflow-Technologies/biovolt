-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0010
-- Soporte multi-pasarela y multi-moneda en payments (Mercado Pago PEN + PayPal USD)
-- ============================================================================

SET search_path TO biovolt_bd, public;

ALTER TABLE biovolt_bd.payments
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'MERCADO_PAGO',
  ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'PEN',
  ADD COLUMN IF NOT EXISTS amount_usd NUMERIC(10,2);
