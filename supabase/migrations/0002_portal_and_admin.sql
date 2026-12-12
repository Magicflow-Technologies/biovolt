-- ============================================================================
-- Migración 0002: Soporte para Portal de Usuario (OTP WhatsApp) y Panel Admin
-- Schema: biovolt_bd
-- ============================================================================

-- 1. Códigos OTP temporales (10 min) para acceso sin contraseña al portal /app
CREATE TABLE IF NOT EXISTS biovolt_bd.auth_otp_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES biovolt_bd.users (id) ON DELETE CASCADE,
  phone_number TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts SMALLINT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auth_otp_phone_created
  ON biovolt_bd.auth_otp_codes (phone_number, created_at DESC);

-- 2. Auditoría de acciones administrativas (altas, bloqueos, cambios de fase, reseteo de cuota)
CREATE TABLE IF NOT EXISTS biovolt_bd.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id UUID REFERENCES biovolt_bd.users (id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created
  ON biovolt_bd.admin_audit_logs (created_at DESC);

-- Permisos y RLS (solo service_role)
GRANT ALL ON biovolt_bd.auth_otp_codes, biovolt_bd.admin_audit_logs TO service_role;
REVOKE ALL ON biovolt_bd.auth_otp_codes, biovolt_bd.admin_audit_logs FROM anon, authenticated;

ALTER TABLE biovolt_bd.auth_otp_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE biovolt_bd.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_all_auth_otp_codes" ON biovolt_bd.auth_otp_codes;
CREATE POLICY "service_role_all_auth_otp_codes"
  ON biovolt_bd.auth_otp_codes FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_admin_audit_logs" ON biovolt_bd.admin_audit_logs;
CREATE POLICY "service_role_all_admin_audit_logs"
  ON biovolt_bd.admin_audit_logs FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
