-- ============================================================================
-- Migración 0005: Pasarela de pagos Mercado Pago (Checkout Pro Perú - PEN)
-- Schema: biovolt_bd
-- ============================================================================

CREATE TABLE IF NOT EXISTS biovolt_bd.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES biovolt_bd.users (id) ON DELETE SET NULL,
  plan_code TEXT NOT NULL
    CHECK (plan_code IN ('BASICO_MENSUAL', 'BASICO_TRIMESTRAL', 'FAMILIAR_MENSUAL')),
  amount_pen NUMERIC(10,2) NOT NULL CHECK (amount_pen > 0),
  currency TEXT NOT NULL DEFAULT 'PEN',
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  mp_preference_id TEXT,
  mp_payment_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'IN_PROCESS', 'REFUNDED', 'CHARGED_BACK')),
  payment_method TEXT,
  raw_metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_user_created
  ON biovolt_bd.payments (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_mp_payment_id
  ON biovolt_bd.payments (mp_payment_id)
  WHERE mp_payment_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_payments_updated_at ON biovolt_bd.payments;
CREATE TRIGGER trg_payments_updated_at
  BEFORE UPDATE ON biovolt_bd.payments
  FOR EACH ROW EXECUTE FUNCTION biovolt_bd.set_updated_at();

-- Permisos y RLS
GRANT ALL ON biovolt_bd.payments TO service_role;
GRANT SELECT ON biovolt_bd.payments TO authenticated;
REVOKE ALL ON biovolt_bd.payments FROM anon;

ALTER TABLE biovolt_bd.payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_all_payments" ON biovolt_bd.payments;
CREATE POLICY "service_role_all_payments"
  ON biovolt_bd.payments FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "authenticated_read_own_payments" ON biovolt_bd.payments;
CREATE POLICY "authenticated_read_own_payments"
  ON biovolt_bd.payments FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
