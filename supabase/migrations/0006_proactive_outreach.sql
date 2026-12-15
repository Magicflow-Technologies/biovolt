-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0006
-- Seguimiento proactivo (inactividad 3 días) y avisos generales (Plantilla Meta)
-- ============================================================================

SET search_path TO biovolt_bd, public;

-- 1) Fecha del último mensaje proactivo enviado al usuario (para respetar cooldown)
ALTER TABLE biovolt_bd.users
  ADD COLUMN IF NOT EXISTS last_proactive_sent_at TIMESTAMPTZ;

-- 2) Historial de mensajes proactivos / avisos generales enviados vía plantilla Meta
CREATE TABLE IF NOT EXISTS biovolt_bd.proactive_messages_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES biovolt_bd.users(id) ON DELETE CASCADE,
  phone_number TEXT NOT NULL,
  trigger_type TEXT NOT NULL CHECK (trigger_type IN ('INACTIVITY_3D', 'ADMIN_BROADCAST', 'ADMIN_SINGLE')),
  template_name TEXT NOT NULL,
  message_body TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SENT', 'FAILED')),
  error_message TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_proactive_messages_user_sent
  ON biovolt_bd.proactive_messages_log (user_id, sent_at DESC);

ALTER TABLE biovolt_bd.proactive_messages_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_all_proactive_messages_log ON biovolt_bd.proactive_messages_log;
CREATE POLICY service_role_all_proactive_messages_log
  ON biovolt_bd.proactive_messages_log
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

GRANT ALL ON biovolt_bd.proactive_messages_log TO service_role;
