-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0014
-- Cuentas individuales de Asesoras (/asesor) + Cola de llamadas, Speech IA y notas
-- ============================================================================

SET search_path TO biovolt_bd, public;

-- 1. Cuentas individuales del equipo de Asesoras (sin privilegios destructivos de Super Admin)
CREATE TABLE IF NOT EXISTS biovolt_bd.advisors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) > 0),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  whatsapp_number TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_advisors_email_lower
  ON biovolt_bd.advisors (lower(email));

CREATE INDEX IF NOT EXISTS idx_advisors_active
  ON biovolt_bd.advisors (active);

ALTER TABLE biovolt_bd.advisors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_all_advisors ON biovolt_bd.advisors;
CREATE POLICY service_role_all_advisors
  ON biovolt_bd.advisors
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

GRANT ALL ON biovolt_bd.advisors TO service_role;

-- 2. Seguimiento de llamada de bienvenida/venta, caché del Speech IA y notas compartidas con el bot
ALTER TABLE biovolt_bd.biological_profiles
  ADD COLUMN IF NOT EXISTS onboarding_call_status TEXT NOT NULL DEFAULT 'PENDIENTE'
    CHECK (onboarding_call_status IN ('PENDIENTE', 'NO_CONTESTO', 'REAGENDAR', 'COMPLETADA')),
  ADD COLUMN IF NOT EXISTS onboarding_call_notes TEXT,
  ADD COLUMN IF NOT EXISTS onboarding_call_advisor_id UUID REFERENCES biovolt_bd.advisors(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS onboarding_call_advisor_name TEXT,
  ADD COLUMN IF NOT EXISTS onboarding_call_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS onboarding_speech_cache TEXT,
  ADD COLUMN IF NOT EXISTS onboarding_speech_updated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_profiles_onboarding_call_status
  ON biovolt_bd.biological_profiles (onboarding_call_status);
