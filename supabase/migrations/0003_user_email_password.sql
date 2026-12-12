-- ============================================================================
-- Migración 0003: Correo y contraseña para acceso al Portal de Usuario (/app)
-- Schema: biovolt_bd
-- ============================================================================

ALTER TABLE biovolt_bd.users
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS password_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower_unique
  ON biovolt_bd.users (LOWER(email))
  WHERE email IS NOT NULL;
