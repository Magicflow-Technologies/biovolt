-- ============================================================================
-- Migración 0001: Esquema inicial SaaS de Acompañamiento Nutricional (WhatsApp)
-- Schema dedicado: biovolt_bd
-- Motor: PostgreSQL (Supabase) con Row Level Security (RLS)
-- Principios: Zero-Retention para archivos clínicos, RF-05 confirmación expresa,
--             catálogo cerrado 80/20 (16 códigos) y control estricto de fases.
--
-- IMPORTANTE EN SUPABASE DASHBOARD:
-- Ve a Project Settings → API → Exposed schemas y agrega: biovolt_bd
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SCHEMA IF NOT EXISTS biovolt_bd;

-- ----------------------------------------------------------------------------
-- 1. TIPOS ENUMERADOS (en schema biovolt_bd)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'user_status_enum' AND n.nspname = 'biovolt_bd'
  ) THEN
    CREATE TYPE biovolt_bd.user_status_enum AS ENUM (
      'LEAD',
      'ONBOARDING',
      'ACTIVO_FASE_1',
      'ACTIVO_FASE_2',
      'ACTIVO_FASE_3',
      'PAUSADO',
      'BLOQUEADO_ROJO'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'traffic_light_enum' AND n.nspname = 'biovolt_bd'
  ) THEN
    CREATE TYPE biovolt_bd.traffic_light_enum AS ENUM (
      'VERDE',
      'AMARILLO',
      'ROJO'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'subscription_status_enum' AND n.nspname = 'biovolt_bd'
  ) THEN
    CREATE TYPE biovolt_bd.subscription_status_enum AS ENUM (
      'NONE',
      'ACTIVE',
      'PAST_DUE',
      'CANCELED',
      'EXPIRED'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'peru_region_enum' AND n.nspname = 'biovolt_bd'
  ) THEN
    CREATE TYPE biovolt_bd.peru_region_enum AS ENUM (
      'Costa',
      'Sierra',
      'Selva'
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'router_urgency_enum' AND n.nspname = 'biovolt_bd'
  ) THEN
    CREATE TYPE biovolt_bd.router_urgency_enum AS ENUM (
      'LOW',
      'MEDIUM',
      'RED_FLAG'
    );
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. TABLA: biovolt_bd.users
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS biovolt_bd.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_number TEXT NOT NULL UNIQUE,
  full_name TEXT,
  status biovolt_bd.user_status_enum NOT NULL DEFAULT 'LEAD',
  traffic_light biovolt_bd.traffic_light_enum NOT NULL DEFAULT 'VERDE',

  -- Control de fases y reevaluaciones periódicas (ej. Mes 4 / 120 días)
  phase_started_at TIMESTAMPTZ,
  next_evaluation_at TIMESTAMPTZ,

  -- Control de onboarding / ficha bloqueada (RF-05)
  baseline_locked BOOLEAN NOT NULL DEFAULT FALSE,
  lead_message_count INTEGER NOT NULL DEFAULT 0 CHECK (lead_message_count >= 0),

  -- Suscripción y cuotas (Plan Básico S/ 30 / ~$9 USD mensuales)
  plan_type TEXT NOT NULL DEFAULT 'LEAD_FREE'
    CHECK (plan_type IN ('LEAD_FREE', 'PLAN_BASICO', 'PLAN_FAMILIAR')),
  subscription_status biovolt_bd.subscription_status_enum NOT NULL DEFAULT 'NONE',
  subscription_expires_at TIMESTAMPTZ,
  monthly_message_count INTEGER NOT NULL DEFAULT 0 CHECK (monthly_message_count >= 0),
  quota_reset_at TIMESTAMPTZ NOT NULL DEFAULT (DATE_TRUNC('month', NOW()) + INTERVAL '1 month'),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_phone_number ON biovolt_bd.users (phone_number);
CREATE INDEX IF NOT EXISTS idx_users_status_traffic ON biovolt_bd.users (status, traffic_light);
CREATE INDEX IF NOT EXISTS idx_users_next_evaluation ON biovolt_bd.users (next_evaluation_at)
  WHERE next_evaluation_at IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. TABLA: biovolt_bd.biological_profiles (Ficha Biológica Viva — RF-05, 1:1)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS biovolt_bd.biological_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES biovolt_bd.users (id) ON DELETE CASCADE,
  age SMALLINT CHECK (age IS NULL OR (age >= 0 AND age <= 120)),
  sex TEXT CHECK (sex IS NULL OR sex IN ('M', 'F', 'OTRO')),
  region_peru biovolt_bd.peru_region_enum,

  -- Etiquetas estandarizadas: gastritis, reflujo, calculos_vesicula, sin_vesicula,
  -- sin_apendice, hipertension, diabetes_medicada, enfermedad_renal,
  -- embarazo_lactancia, menopausia, estres_cronico_insomnio,
  -- trasplante_inmunosupresores, higado_graso, etc.
  baseline_conditions TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  medications TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  dietary_preferences JSONB NOT NULL DEFAULT '{}'::JSONB,
  current_goals TEXT,

  -- RF-05: Cola de confirmaciones pendientes (condiciones nuevas o lab_flags propuestos)
  -- Nada se escribe en baseline_conditions ni user_lab_flags hasta confirmación expresa.
  pending_profile_confirmations JSONB NOT NULL DEFAULT '[]'::JSONB,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bio_profiles_conditions_gin
  ON biovolt_bd.biological_profiles USING GIN (baseline_conditions);

-- ----------------------------------------------------------------------------
-- 4. TABLA: biovolt_bd.lab_flag_catalog (Catálogo cerrado 80/20 de 16 códigos)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS biovolt_bd.lab_flag_catalog (
  flag_code TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  display_name TEXT NOT NULL,
  clinical_summary TEXT NOT NULL,
  recommended_traffic_light biovolt_bd.traffic_light_enum NOT NULL DEFAULT 'AMARILLO',
  requires_medical_hold BOOLEAN NOT NULL DEFAULT FALSE,
  blocks_high_sodium BOOLEAN NOT NULL DEFAULT FALSE,
  blocks_fasting BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed idempotente de los 16 códigos estándar
INSERT INTO biovolt_bd.lab_flag_catalog (
  flag_code,
  category,
  display_name,
  clinical_summary,
  recommended_traffic_light,
  requires_medical_hold,
  blocks_high_sodium,
  blocks_fasting
)
VALUES
  ('FLAG_GLU_HIGH',     'metabolico',     'Glucosa en ayunas elevada',              'Glucosa en ayunas en rango de alerta (100-125 mg/dL). Priorizar reducción de harinas/azúcares y cierre nocturno.',                 'AMARILLO', FALSE, FALSE, FALSE),
  ('FLAG_GLU_CRITICAL', 'metabolico',     'Glucosa crítica / diabetes descontrolada','Glucosa >= 126 mg/dL o control glucémico crítico. Requiere supervisión médica; prohibido ayunos largos o recortes extremos.',       'ROJO',     TRUE,  FALSE, TRUE),
  ('FLAG_HBA1C_HIGH',   'metabolico',     'Hemoglobina glicosilada (HbA1c) alta',   'HbA1c elevada (>= 5.7%). Reforzar baja carga glucémica, proteína real y seguimiento médico.',                                       'AMARILLO', FALSE, FALSE, FALSE),
  ('FLAG_TG_HIGH',      'lipidos',        'Triglicéridos elevados',                 'Triglicéridos >= 150 mg/dL. Señal de exceso acumulado de harinas, fructosa o alcohol.',                                             'AMARILLO', FALSE, FALSE, FALSE),
  ('FLAG_HDL_LOW',      'lipidos',        'Colesterol HDL bajo',                    'HDL por debajo del rango óptimo. Priorizar grasas reales limpias y entrenamiento de fuerza.',                                       'AMARILLO', FALSE, FALSE, FALSE),
  ('FLAG_LDL_HIGH',     'lipidos',        'Colesterol LDL elevado',                 'LDL por encima de referencia. Priorizar grasas monoinsaturadas/pescado azul y revisión médica cardiovascular.',                     'AMARILLO', FALSE, FALSE, FALSE),
  ('FLAG_ALT_AST_HIGH', 'hepatico',       'Transaminasas (ALT/AST) elevadas',       'TGO/AST o TGP/ALT elevadas. Priorizar descanso hepático nocturno, cero alcohol y cero fructosa.',                                   'AMARILLO', FALSE, FALSE, FALSE),
  ('FLAG_GGT_HIGH',     'hepatico',       'GGT elevada',                            'Gamma-glutamil transferasa elevada. Reforzar descanso hepático y evaluar vías biliares con médico.',                                'AMARILLO', FALSE, FALSE, FALSE),
  ('FLAG_URIC_HIGH',    'metabolico',     'Ácido úrico elevado',                    'Ácido úrico elevado. Evitar cerveza/fructosa líquida, moderar vísceras y cuidar hidratación.',                                      'AMARILLO', FALSE, FALSE, FALSE),
  ('FLAG_RENAL_ALERT',  'renal',          'Alerta de función renal',                'Creatinina/urea alteradas o TFG reducida. BLOQUEO TOTAL de cargas altas de sal, suero hipertónico y bicarbonato.',                  'ROJO',     TRUE,  TRUE,  TRUE),
  ('FLAG_BP_HIGH',      'cardiovascular', 'Presión arterial elevada',               'Presión arterial >= 130/80 persistente o HTA. BLOQUEO TOTAL de cargas altas de sal, suero hipertónico y bicarbonato.',              'ROJO',     TRUE,  TRUE,  FALSE),
  ('FLAG_THYROID_HYPO', 'endocrino',      'Indicador de hipotiroidismo (TSH alta)', 'TSH elevada o perfil hipotiroideo. No forzar ayunos largos; priorizar densidad nutricional y seguir tratamiento médico.',           'AMARILLO', FALSE, FALSE, TRUE),
  ('FLAG_THYROID_HYPER','endocrino',      'Indicador de hipertiroidismo',           'TSH suprimida / T4 elevada. Prohibido ayunos o déficits agresivos; prioridad endocrinológica.',                                     'ROJO',     TRUE,  FALSE, TRUE),
  ('FLAG_ANEMIA_LOW',   'hematologico',   'Hemoglobina o ferritina baja',           'Indicador de anemia o baja reserva de hierro. Priorizar hierro hemo/B12 y descartar causa médica.',                                 'AMARILLO', FALSE, FALSE, FALSE),
  ('FLAG_VITD_LOW',     'micronutrientes','Déficit de Vitamina D',                  'Vitamina D baja. Reforzar exposición solar segura, pescados grasos/yemas y coordinar suplementación médica.',                       'VERDE',    FALSE, FALSE, FALSE),
  ('FLAG_CRP_HIGH',     'inflamatorio',   'Proteína C Reactiva (PCR) elevada',      'Marcador de inflamación sistémica elevado. Reforzar alimentación limpia sin aceites refinados y evaluar foco con médico.',          'AMARILLO', FALSE, FALSE, FALSE)
ON CONFLICT (flag_code) DO UPDATE SET
  category = EXCLUDED.category,
  display_name = EXCLUDED.display_name,
  clinical_summary = EXCLUDED.clinical_summary,
  recommended_traffic_light = EXCLUDED.recommended_traffic_light,
  requires_medical_hold = EXCLUDED.requires_medical_hold,
  blocks_high_sodium = EXCLUDED.blocks_high_sodium,
  blocks_fasting = EXCLUDED.blocks_fasting;

-- ----------------------------------------------------------------------------
-- 5. TABLA: biovolt_bd.user_lab_flags
--    Solo guarda (user_id, flag_code, confirmed_by_user, recorded_at).
--    NUNCA archivos PDF/imágenes ni valores numéricos crudos.
--    CHECK (confirmed_by_user = TRUE) refuerza RF-05 a nivel de base de datos.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS biovolt_bd.user_lab_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES biovolt_bd.users (id) ON DELETE CASCADE,
  flag_code TEXT NOT NULL REFERENCES biovolt_bd.lab_flag_catalog (flag_code) ON DELETE RESTRICT,
  confirmed_by_user BOOLEAN NOT NULL CHECK (confirmed_by_user = TRUE),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, flag_code)
);

CREATE INDEX IF NOT EXISTS idx_user_lab_flags_user_id ON biovolt_bd.user_lab_flags (user_id);

-- ----------------------------------------------------------------------------
-- 6. TABLA: biovolt_bd.suggested_lab_categories (Cola de auditoría SIN PII)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS biovolt_bd.suggested_lab_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  normalized_key TEXT NOT NULL UNIQUE,
  suggested_name TEXT NOT NULL,
  context_hint TEXT,
  occurrence_count INTEGER NOT NULL DEFAULT 1 CHECK (occurrence_count >= 1),
  review_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (review_status IN ('PENDING', 'APPROVED', 'REJECTED')),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. TABLA: biovolt_bd.conversation_messages (Historial acotado)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS biovolt_bd.conversation_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES biovolt_bd.users (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'text'
    CHECK (media_type IN ('text', 'audio', 'image_lab_ephemeral', 'pdf_lab_ephemeral')),
  wa_message_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conv_messages_user_created
  ON biovolt_bd.conversation_messages (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. TABLA: biovolt_bd.agent_audit_logs (Telemetría de enrutamiento y caché)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS biovolt_bd.agent_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES biovolt_bd.users (id) ON DELETE CASCADE,
  conversation_message_id UUID REFERENCES biovolt_bd.conversation_messages (id) ON DELETE SET NULL,
  loaded_primary_skills TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  loaded_secondary_skills TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  router_urgency biovolt_bd.router_urgency_enum NOT NULL DEFAULT 'LOW',
  guardrails_triggered TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  cached_prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  white_label_sanitized BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agent_audit_user_created
  ON biovolt_bd.agent_audit_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_audit_urgency
  ON biovolt_bd.agent_audit_logs (router_urgency, created_at DESC)
  WHERE router_urgency = 'RED_FLAG';

-- ----------------------------------------------------------------------------
-- 9. TABLA: biovolt_bd.human_escalations (Soporte / Ley N.° 29733 / alertas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS biovolt_bd.human_escalations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES biovolt_bd.users (id) ON DELETE CASCADE,
  reason TEXT NOT NULL
    CHECK (reason IN ('BILLING', 'TECHNICAL', 'CANCELLATION', 'DATA_DELETION_29733', 'RED_FLAG_MEDICAL', 'OTHER')),
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_human_escalations_status
  ON biovolt_bd.human_escalations (status, created_at DESC);

-- ----------------------------------------------------------------------------
-- 10. TRIGGERS Y FUNCIONES DE INTEGRIDAD CLÍNICA Y CUOTAS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION biovolt_bd.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_updated_at ON biovolt_bd.users;
CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON biovolt_bd.users
  FOR EACH ROW EXECUTE FUNCTION biovolt_bd.set_updated_at();

DROP TRIGGER IF EXISTS trg_biological_profiles_updated_at ON biovolt_bd.biological_profiles;
CREATE TRIGGER trg_biological_profiles_updated_at
  BEFORE UPDATE ON biovolt_bd.biological_profiles
  FOR EACH ROW EXECUTE FUNCTION biovolt_bd.set_updated_at();

-- Defensa en profundidad en BD: trasplante_inmunosupresores fuerza traffic_light = 'ROJO'
CREATE OR REPLACE FUNCTION biovolt_bd.enforce_transplant_red_flag()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  IF 'trasplante_inmunosupresores' = ANY(NEW.baseline_conditions) THEN
    UPDATE biovolt_bd.users
    SET
      traffic_light = 'ROJO',
      status = CASE
        WHEN status IN ('ACTIVO_FASE_1', 'ACTIVO_FASE_2', 'ACTIVO_FASE_3', 'ONBOARDING')
          THEN 'BLOQUEADO_ROJO'::biovolt_bd.user_status_enum
        ELSE status
      END,
      updated_at = NOW()
    WHERE id = NEW.user_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_transplant_red_flag ON biovolt_bd.biological_profiles;
CREATE TRIGGER trg_enforce_transplant_red_flag
  AFTER INSERT OR UPDATE OF baseline_conditions ON biovolt_bd.biological_profiles
  FOR EACH ROW EXECUTE FUNCTION biovolt_bd.enforce_transplant_red_flag();

-- Incremento atómico de cuota mensual con reseteo automático al cruzar quota_reset_at
CREATE OR REPLACE FUNCTION biovolt_bd.consume_user_message_quota(
  p_user_id UUID,
  p_monthly_limit INTEGER
)
RETURNS TABLE (
  allowed BOOLEAN,
  current_count INTEGER,
  quota_reset_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_count INTEGER;
  v_reset TIMESTAMPTZ;
BEGIN
  SELECT u.monthly_message_count, u.quota_reset_at
  INTO v_count, v_reset
  FROM biovolt_bd.users u
  WHERE u.id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 0, NOW();
    RETURN;
  END IF;

  IF NOW() >= v_reset THEN
    v_count := 0;
    v_reset := DATE_TRUNC('month', NOW()) + INTERVAL '1 month';
  END IF;

  IF v_count >= p_monthly_limit THEN
    RETURN QUERY SELECT FALSE, v_count, v_reset;
    RETURN;
  END IF;

  v_count := v_count + 1;

  UPDATE biovolt_bd.users
  SET
    monthly_message_count = v_count,
    quota_reset_at = v_reset,
    updated_at = NOW()
  WHERE id = p_user_id;

  RETURN QUERY SELECT TRUE, v_count, v_reset;
END;
$$;

-- Upsert seguro sin PII para suggested_lab_categories
CREATE OR REPLACE FUNCTION biovolt_bd.record_suggested_lab_category(
  p_normalized_key TEXT,
  p_suggested_name TEXT,
  p_context_hint TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO biovolt_bd.suggested_lab_categories (
    normalized_key,
    suggested_name,
    context_hint,
    occurrence_count,
    first_seen_at,
    last_seen_at
  )
  VALUES (
    LOWER(TRIM(p_normalized_key)),
    TRIM(p_suggested_name),
    p_context_hint,
    1,
    NOW(),
    NOW()
  )
  ON CONFLICT (normalized_key) DO UPDATE SET
    occurrence_count = biovolt_bd.suggested_lab_categories.occurrence_count + 1,
    last_seen_at = NOW();
END;
$$;

-- ----------------------------------------------------------------------------
-- 11. PERMISOS DE SCHEMA Y ROW LEVEL SECURITY (RLS) EN TODAS LAS TABLAS
-- ----------------------------------------------------------------------------
REVOKE ALL ON SCHEMA biovolt_bd FROM PUBLIC;
REVOKE ALL ON SCHEMA biovolt_bd FROM anon;

GRANT USAGE ON SCHEMA biovolt_bd TO service_role;
GRANT USAGE ON SCHEMA biovolt_bd TO authenticated;

GRANT ALL ON ALL TABLES IN SCHEMA biovolt_bd TO service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA biovolt_bd TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA biovolt_bd TO service_role;

GRANT SELECT ON biovolt_bd.users,
  biovolt_bd.biological_profiles,
  biovolt_bd.lab_flag_catalog,
  biovolt_bd.user_lab_flags,
  biovolt_bd.conversation_messages TO authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA biovolt_bd
  GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA biovolt_bd
  GRANT ALL ON ROUTINES TO service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA biovolt_bd
  GRANT ALL ON SEQUENCES TO service_role;

ALTER TABLE biovolt_bd.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE biovolt_bd.biological_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE biovolt_bd.lab_flag_catalog ENABLE ROW LEVEL SECURITY;
ALTER TABLE biovolt_bd.user_lab_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE biovolt_bd.suggested_lab_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE biovolt_bd.conversation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE biovolt_bd.agent_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE biovolt_bd.human_escalations ENABLE ROW LEVEL SECURITY;

-- Acceso completo únicamente para el backend (service_role)
DROP POLICY IF EXISTS "service_role_all_users" ON biovolt_bd.users;
CREATE POLICY "service_role_all_users"
  ON biovolt_bd.users FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_biological_profiles" ON biovolt_bd.biological_profiles;
CREATE POLICY "service_role_all_biological_profiles"
  ON biovolt_bd.biological_profiles FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_lab_flag_catalog" ON biovolt_bd.lab_flag_catalog;
CREATE POLICY "service_role_all_lab_flag_catalog"
  ON biovolt_bd.lab_flag_catalog FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_user_lab_flags" ON biovolt_bd.user_lab_flags;
CREATE POLICY "service_role_all_user_lab_flags"
  ON biovolt_bd.user_lab_flags FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_suggested_lab_categories" ON biovolt_bd.suggested_lab_categories;
CREATE POLICY "service_role_all_suggested_lab_categories"
  ON biovolt_bd.suggested_lab_categories FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_conversation_messages" ON biovolt_bd.conversation_messages;
CREATE POLICY "service_role_all_conversation_messages"
  ON biovolt_bd.conversation_messages FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_agent_audit_logs" ON biovolt_bd.agent_audit_logs;
CREATE POLICY "service_role_all_agent_audit_logs"
  ON biovolt_bd.agent_audit_logs FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

DROP POLICY IF EXISTS "service_role_all_human_escalations" ON biovolt_bd.human_escalations;
CREATE POLICY "service_role_all_human_escalations"
  ON biovolt_bd.human_escalations FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);

-- Lectura controlada para usuarios autenticados de un eventual portal web (solo sus propios datos)
DROP POLICY IF EXISTS "authenticated_read_own_user" ON biovolt_bd.users;
CREATE POLICY "authenticated_read_own_user"
  ON biovolt_bd.users FOR SELECT TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "authenticated_read_own_profile" ON biovolt_bd.biological_profiles;
CREATE POLICY "authenticated_read_own_profile"
  ON biovolt_bd.biological_profiles FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "authenticated_read_lab_catalog" ON biovolt_bd.lab_flag_catalog;
CREATE POLICY "authenticated_read_lab_catalog"
  ON biovolt_bd.lab_flag_catalog FOR SELECT TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "authenticated_read_own_lab_flags" ON biovolt_bd.user_lab_flags;
CREATE POLICY "authenticated_read_own_lab_flags"
  ON biovolt_bd.user_lab_flags FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "authenticated_read_own_messages" ON biovolt_bd.conversation_messages;
CREATE POLICY "authenticated_read_own_messages"
  ON biovolt_bd.conversation_messages FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Revocar permisos directos al rol anon por principio de mínimo privilegio
REVOKE ALL ON biovolt_bd.users FROM anon;
REVOKE ALL ON biovolt_bd.biological_profiles FROM anon;
REVOKE ALL ON biovolt_bd.lab_flag_catalog FROM anon;
REVOKE ALL ON biovolt_bd.user_lab_flags FROM anon;
REVOKE ALL ON biovolt_bd.suggested_lab_categories FROM anon;
REVOKE ALL ON biovolt_bd.conversation_messages FROM anon;
REVOKE ALL ON biovolt_bd.agent_audit_logs FROM anon;
REVOKE ALL ON biovolt_bd.human_escalations FROM anon;
