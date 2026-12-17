-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0013
-- Chat de soporte integrado entre perfil de usuario (/app) y panel admin (/admin)
-- ============================================================================

SET search_path TO biovolt_bd, public;

CREATE TABLE IF NOT EXISTS biovolt_bd.support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES biovolt_bd.users(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('USER', 'ADMIN')),
  message TEXT NOT NULL CHECK (char_length(trim(message)) > 0),
  read_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
  read_by_user BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_messages_user_created
  ON biovolt_bd.support_messages (user_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_support_messages_admin_unread
  ON biovolt_bd.support_messages (user_id, created_at DESC)
  WHERE sender_role = 'USER' AND read_by_admin = FALSE;

ALTER TABLE biovolt_bd.support_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_all_support_messages ON biovolt_bd.support_messages;
CREATE POLICY service_role_all_support_messages
  ON biovolt_bd.support_messages
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

GRANT ALL ON biovolt_bd.support_messages TO service_role;
