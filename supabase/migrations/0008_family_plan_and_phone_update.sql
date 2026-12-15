-- ============================================================================
-- BioVolt (Bioelectric Vitality) — Migración 0008
-- Plan Familiar (3 cupos: 1 titular + 2 acompañantes) + Transferencia de Titular
-- + Cambio de número manteniendo historial
-- ============================================================================

SET search_path TO biovolt_bd, public;

-- 1) Grupos familiares (1 titular responsable de pagos, hasta 3 cupos en total)
CREATE TABLE IF NOT EXISTS biovolt_bd.family_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES biovolt_bd.users(id) ON DELETE RESTRICT,
  max_seats SMALLINT NOT NULL DEFAULT 3 CHECK (max_seats BETWEEN 2 AND 6),
  subscription_status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (subscription_status IN ('ACTIVE', 'PAST_DUE', 'CANCELED', 'EXPIRED')),
  subscription_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_family_groups_owner
  ON biovolt_bd.family_groups (owner_user_id);

-- 2) Integrantes / Cupos de cada grupo familiar
CREATE TABLE IF NOT EXISTS biovolt_bd.family_group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES biovolt_bd.family_groups(id) ON DELETE CASCADE,
  seat_number SMALLINT NOT NULL CHECK (seat_number BETWEEN 1 AND 6),
  user_id UUID REFERENCES biovolt_bd.users(id) ON DELETE SET NULL,
  seat_role TEXT NOT NULL CHECK (seat_role IN ('OWNER', 'MEMBER')),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'INVITED', 'REVOKED', 'SAFETY_BLOCKED')),
  invited_phone TEXT,
  invited_name TEXT,
  invite_token TEXT UNIQUE,
  last_reassigned_at TIMESTAMPTZ,
  seat_quota_carried INTEGER NOT NULL DEFAULT 0 CHECK (seat_quota_carried >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Un solo registro activo o invitado por asiento dentro del mismo grupo
CREATE UNIQUE INDEX IF NOT EXISTS idx_family_group_active_seat
  ON biovolt_bd.family_group_members (group_id, seat_number)
  WHERE status IN ('ACTIVE', 'INVITED');

-- Un usuario solo puede ocupar un cupo activo a la vez
CREATE UNIQUE INDEX IF NOT EXISTS idx_family_group_active_user
  ON biovolt_bd.family_group_members (user_id)
  WHERE user_id IS NOT NULL AND status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_family_group_members_group
  ON biovolt_bd.family_group_members (group_id, seat_number);

-- Trigger updated_at
DROP TRIGGER IF EXISTS trg_family_groups_updated_at ON biovolt_bd.family_groups;
CREATE TRIGGER trg_family_groups_updated_at
  BEFORE UPDATE ON biovolt_bd.family_groups
  FOR EACH ROW EXECUTE FUNCTION biovolt_bd.set_updated_at();

DROP TRIGGER IF EXISTS trg_family_group_members_updated_at ON biovolt_bd.family_group_members;
CREATE TRIGGER trg_family_group_members_updated_at
  BEFORE UPDATE ON biovolt_bd.family_group_members
  FOR EACH ROW EXECUTE FUNCTION biovolt_bd.set_updated_at();

-- RLS estricto (solo service_role)
ALTER TABLE biovolt_bd.family_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE biovolt_bd.family_group_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_all_family_groups ON biovolt_bd.family_groups;
CREATE POLICY service_role_all_family_groups
  ON biovolt_bd.family_groups
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS service_role_all_family_group_members ON biovolt_bd.family_group_members;
CREATE POLICY service_role_all_family_group_members
  ON biovolt_bd.family_group_members
  FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

GRANT ALL ON biovolt_bd.family_groups TO service_role;
GRANT ALL ON biovolt_bd.family_group_members TO service_role;
