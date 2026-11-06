-- ==============================================================================
-- FINORA FINANCIAL INTELLIGENCE — P2 GOAL-BASED INTELLIGENCE MIGRATION
-- Database: Finora-Dev (xlzwbptcxwneaecwqfzh)
-- Pre-execution approval: PRE_WRITE_DB_APPROVAL gate required before execution.
-- Status: ARCHITECT DRAFT — DO NOT EXECUTE DIRECT DB WRITES WITHOUT APPROVAL.
-- Classification: Mostly additive schema migration with intentional transactional
--                 RPC signature replacements.
-- ==============================================================================

BEGIN;

-- 1. ENUM TYPES (Idempotent)
DO $$ BEGIN
  CREATE TYPE public.goal_type_enum AS ENUM (
    'emergency_fund',
    'gadget',
    'education',
    'travel',
    'business_capital',
    'skill_capital',
    'investment_capital',
    'asset_purchase',
    'income_target',
    'custom'
  );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE public.goal_lifecycle_status AS ENUM (
    'in_progress',
    'completed',
    'paused',
    'abandoned'
  );
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 2. FINANCIAL GOALS TABLE (1:N with users, RLS enabled)
CREATE TABLE IF NOT EXISTS public.financial_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  goal_type public.goal_type_enum NOT NULL DEFAULT 'custom',
  target_amount NUMERIC(15, 2) NOT NULL CHECK (target_amount > 0),
  initial_progress NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (initial_progress >= 0),
  target_date DATE DEFAULT NULL,
  monthly_allocation NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (monthly_allocation >= 0),
  status public.goal_lifecycle_status NOT NULL DEFAULT 'in_progress',
  notes TEXT DEFAULT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_financial_goals_id_user UNIQUE (id, user_id)
);

-- RLS
ALTER TABLE public.financial_goals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can manage own financial goals" ON public.financial_goals;

CREATE POLICY "Users can manage own financial goals"
  ON public.financial_goals
  FOR ALL TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

REVOKE ALL ON TABLE public.financial_goals FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.financial_goals TO authenticated, service_role;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_financial_goals_user_id
  ON public.financial_goals(user_id);

CREATE INDEX IF NOT EXISTS idx_financial_goals_user_status
  ON public.financial_goals(user_id, status);

-- updated_at Trigger
DROP TRIGGER IF EXISTS trg_financial_goals_updated_at ON public.financial_goals;
CREATE TRIGGER trg_financial_goals_updated_at
  BEFORE UPDATE ON public.financial_goals
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. TRANSACTIONS SCHEMA ADDITIONS (Explicit Compound FK for Zero Cross-User Leakage)
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS goal_id UUID DEFAULT NULL;

DO $$ BEGIN
  ALTER TABLE public.transactions
    ADD CONSTRAINT fk_transactions_goal_user
    FOREIGN KEY (goal_id, user_id)
    REFERENCES public.financial_goals(id, user_id)
    ON DELETE SET NULL (goal_id);
EXCEPTION WHEN duplicate_object THEN null; END $$;

CREATE INDEX IF NOT EXISTS idx_transactions_goal_id
  ON public.transactions(goal_id)
  WHERE goal_id IS NOT NULL;

-- 4. ATOMIC RPC UPDATES (Backward-Compatible Functions with Explicit Overload Drops)

-- 4.1 create_transaction_atomic (11-parameter function)
-- Drop existing 10-parameter signature from P1 to prevent PostgreSQL PGRST204 overload collision
DROP FUNCTION IF EXISTS public.create_transaction_atomic(
  VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type
);

-- Drop 11-parameter signature if re-running migration
DROP FUNCTION IF EXISTS public.create_transaction_atomic(
  VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type, UUID
);

CREATE OR REPLACE FUNCTION public.create_transaction_atomic(
  p_nama VARCHAR,
  p_nominal NUMERIC,
  p_jenis public.transaction_type,
  p_tanggal DATE DEFAULT CURRENT_DATE,
  p_category_name VARCHAR DEFAULT NULL,
  p_account_id UUID DEFAULT NULL,
  p_merchant VARCHAR DEFAULT NULL,
  p_metode_bayar VARCHAR DEFAULT NULL,
  p_catatan TEXT DEFAULT NULL,
  p_financial_role_override public.financial_role_type DEFAULT NULL,
  p_goal_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_category_id INT;
  v_category_role public.financial_role_type;
  v_effective_role public.financial_role_type;
  v_target_cat_name TEXT;
  v_old_saldo NUMERIC(15, 2);
  v_new_saldo NUMERIC(15, 2) := NULL;
  v_account_name VARCHAR(50) := NULL;
  v_tx_id UUID;
BEGIN
  v_user_id := (select auth.uid());
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: active user session required';
  END IF;

  IF p_nominal IS NULL OR p_nominal <= 0 THEN
    RAISE EXCEPTION 'Nominal transaksi harus lebih besar dari 0';
  END IF;

  v_target_cat_name := COALESCE(
    NULLIF(pg_catalog.btrim(p_category_name), ''),
    CASE WHEN p_jenis = 'masuk' THEN 'Pemasukan' ELSE 'Belanja' END
  );

  -- Resolve category ID and its default financial role
  SELECT c.id, c.financial_role INTO v_category_id, v_category_role
  FROM public.categories c
  WHERE pg_catalog.lower(c.nama_kategori) = pg_catalog.lower(v_target_cat_name)
    AND (c.user_id = v_user_id OR c.user_id IS NULL)
  ORDER BY (c.user_id IS NULL) ASC, c.id ASC
  LIMIT 1;

  IF v_category_id IS NULL THEN
    SELECT c.id, c.financial_role INTO v_category_id, v_category_role
    FROM public.categories c
    WHERE pg_catalog.lower(c.nama_kategori) = CASE WHEN p_jenis = 'masuk' THEN 'pemasukan' ELSE 'belanja' END
      AND c.user_id IS NULL
    LIMIT 1;
  END IF;

  -- Canonical P1 Effective Role Resolution:
  -- 1. Transaction override (including explicit unknown)
  -- 2. Category financial_role (if not unknown)
  -- 3. Legacy jenis fallback (masuk -> income)
  -- 4. unknown
  IF p_financial_role_override IS NOT NULL THEN
    v_effective_role := p_financial_role_override;
  ELSIF v_category_role IS NOT NULL AND v_category_role != 'unknown' THEN
    v_effective_role := v_category_role;
  ELSIF p_jenis = 'masuk' THEN
    v_effective_role := 'income';
  ELSE
    v_effective_role := 'unknown';
  END IF;

  -- Strict Invariant Enforcement:
  -- goal_id IS NOT NULL -> must be outgoing AND effective role MUST BE goal_contribution
  IF p_goal_id IS NOT NULL THEN
    IF p_jenis = 'masuk' THEN
      RAISE EXCEPTION 'Target finansial hanya dapat dikaitkan dengan transaksi pengeluaran';
    END IF;

    IF v_effective_role != 'goal_contribution' THEN
      RAISE EXCEPTION 'Target finansial hanya dapat dikaitkan dengan transaksi yang memiliki peran alokasi target (goal_contribution)';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.financial_goals
      WHERE id = p_goal_id AND user_id = v_user_id
    ) THEN
      RAISE EXCEPTION 'Target finansial tidak ditemukan atau bukan milik pengguna';
    END IF;
  END IF;

  -- Lock & update account balance atomically if account_id is supplied
  IF p_account_id IS NOT NULL THEN
    SELECT a.saldo, a.nama_akun
    INTO v_old_saldo, v_account_name
    FROM public.accounts a
    WHERE a.id = p_account_id
      AND a.user_id = v_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Akun keuangan tidak ditemukan atau bukan milik pengguna';
    END IF;

    IF p_jenis = 'masuk' THEN
      v_new_saldo := v_old_saldo + p_nominal;
    ELSE
      v_new_saldo := GREATEST(0::numeric, v_old_saldo - p_nominal);
    END IF;

    UPDATE public.accounts
    SET saldo = v_new_saldo,
        updated_at = NOW()
    WHERE id = p_account_id
      AND user_id = v_user_id;
  END IF;

  INSERT INTO public.transactions (
    user_id,
    account_id,
    category_id,
    nama,
    nominal,
    jenis,
    tanggal,
    merchant,
    metode_bayar,
    catatan,
    financial_role_override,
    goal_id
  )
  VALUES (
    v_user_id,
    p_account_id,
    v_category_id,
    pg_catalog.btrim(p_nama),
    p_nominal,
    p_jenis,
    COALESCE(p_tanggal, CURRENT_DATE),
    COALESCE(NULLIF(pg_catalog.btrim(p_merchant), ''), pg_catalog.btrim(p_nama)),
    COALESCE(NULLIF(pg_catalog.btrim(p_metode_bayar), ''), v_account_name, 'Bank'),
    p_catatan,
    p_financial_role_override,
    p_goal_id
  )
  RETURNING id INTO v_tx_id;

  RETURN pg_catalog.jsonb_build_object(
    'transaction_id', v_tx_id,
    'account_id', p_account_id,
    'new_balance', v_new_saldo,
    'category_id', v_category_id,
    'goal_id', p_goal_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_transaction_atomic(
  VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type, UUID
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_transaction_atomic(
  VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type, UUID
) TO authenticated, service_role;

-- 4.2 update_transaction_atomic (12-parameter function)
-- Drop existing 11-parameter signature from P1 to prevent PostgreSQL PGRST204 overload collision
DROP FUNCTION IF EXISTS public.update_transaction_atomic(
  UUID, VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type
);

-- Drop 12-parameter signature if re-running migration
DROP FUNCTION IF EXISTS public.update_transaction_atomic(
  UUID, VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type, UUID
);

CREATE OR REPLACE FUNCTION public.update_transaction_atomic(
  p_transaction_id UUID,
  p_nama VARCHAR,
  p_nominal NUMERIC,
  p_jenis public.transaction_type,
  p_tanggal DATE,
  p_category_name VARCHAR DEFAULT NULL,
  p_account_id UUID DEFAULT NULL,
  p_merchant VARCHAR DEFAULT NULL,
  p_metode_bayar VARCHAR DEFAULT NULL,
  p_catatan TEXT DEFAULT NULL,
  p_financial_role_override public.financial_role_type DEFAULT NULL,
  p_goal_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_old_account_id UUID;
  v_old_nominal NUMERIC(15, 2);
  v_old_jenis public.transaction_type;
  v_category_id INT;
  v_category_role public.financial_role_type;
  v_effective_role public.financial_role_type;
  v_target_cat_name TEXT;
  v_old_acc_new_saldo NUMERIC(15, 2) := NULL;
  v_new_acc_new_saldo NUMERIC(15, 2) := NULL;
  v_cur_saldo NUMERIC(15, 2);
BEGIN
  v_user_id := (select auth.uid());
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: active user session required';
  END IF;

  IF p_nominal IS NULL OR p_nominal <= 0 THEN
    RAISE EXCEPTION 'Nominal transaksi harus lebih besar dari 0';
  END IF;

  SELECT t.account_id, t.nominal, t.jenis
  INTO v_old_account_id, v_old_nominal, v_old_jenis
  FROM public.transactions t
  WHERE t.id = p_transaction_id
    AND t.user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi tidak ditemukan atau bukan milik pengguna';
  END IF;

  v_target_cat_name := COALESCE(
    NULLIF(pg_catalog.btrim(p_category_name), ''),
    CASE WHEN p_jenis = 'masuk' THEN 'Pemasukan' ELSE 'Belanja' END
  );

  SELECT c.id, c.financial_role INTO v_category_id, v_category_role
  FROM public.categories c
  WHERE pg_catalog.lower(c.nama_kategori) = pg_catalog.lower(v_target_cat_name)
    AND (c.user_id = v_user_id OR c.user_id IS NULL)
  ORDER BY (c.user_id IS NULL) ASC, c.id ASC
  LIMIT 1;

  -- Canonical P1 Effective Role Resolution:
  IF p_financial_role_override IS NOT NULL THEN
    v_effective_role := p_financial_role_override;
  ELSIF v_category_role IS NOT NULL AND v_category_role != 'unknown' THEN
    v_effective_role := v_category_role;
  ELSIF p_jenis = 'masuk' THEN
    v_effective_role := 'income';
  ELSE
    v_effective_role := 'unknown';
  END IF;

  -- Strict Invariant Enforcement:
  IF p_goal_id IS NOT NULL THEN
    IF p_jenis = 'masuk' THEN
      RAISE EXCEPTION 'Target finansial hanya dapat dikaitkan dengan transaksi pengeluaran';
    END IF;

    IF v_effective_role != 'goal_contribution' THEN
      RAISE EXCEPTION 'Target finansial hanya dapat dikaitkan dengan transaksi yang memiliki peran alokasi target (goal_contribution)';
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM public.financial_goals
      WHERE id = p_goal_id AND user_id = v_user_id
    ) THEN
      RAISE EXCEPTION 'Target finansial tidak ditemukan atau bukan milik pengguna';
    END IF;
  END IF;

  -- Lock involved accounts in deterministic UUID order to prevent deadlocks
  PERFORM 1
  FROM public.accounts a
  WHERE a.user_id = v_user_id
    AND a.id IN (v_old_account_id, p_account_id)
  ORDER BY a.id
  FOR UPDATE;

  -- Reverse old balance impact
  IF v_old_account_id IS NOT NULL THEN
    SELECT a.saldo INTO v_cur_saldo
    FROM public.accounts a
    WHERE a.id = v_old_account_id AND a.user_id = v_user_id;

    IF FOUND THEN
      v_old_acc_new_saldo := CASE
        WHEN v_old_jenis = 'masuk' THEN GREATEST(0::numeric, v_cur_saldo - v_old_nominal)
        ELSE v_cur_saldo + v_old_nominal
      END;

      UPDATE public.accounts
      SET saldo = v_old_acc_new_saldo, updated_at = NOW()
      WHERE id = v_old_account_id AND user_id = v_user_id;
    END IF;
  END IF;

  -- Apply new balance impact
  IF p_account_id IS NOT NULL THEN
    SELECT a.saldo INTO v_cur_saldo
    FROM public.accounts a
    WHERE a.id = p_account_id AND a.user_id = v_user_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Akun keuangan tujuan tidak ditemukan';
    END IF;

    v_new_acc_new_saldo := CASE
      WHEN p_jenis = 'masuk' THEN v_cur_saldo + p_nominal
      ELSE GREATEST(0::numeric, v_cur_saldo - p_nominal)
    END;

    UPDATE public.accounts
    SET saldo = v_new_acc_new_saldo, updated_at = NOW()
    WHERE id = p_account_id AND user_id = v_user_id;
  END IF;

  UPDATE public.transactions
  SET account_id = p_account_id,
      category_id = COALESCE(v_category_id, category_id),
      nama = pg_catalog.btrim(p_nama),
      nominal = p_nominal,
      jenis = p_jenis,
      tanggal = COALESCE(p_tanggal, tanggal),
      merchant = COALESCE(NULLIF(pg_catalog.btrim(p_merchant), ''), merchant),
      metode_bayar = COALESCE(NULLIF(pg_catalog.btrim(p_metode_bayar), ''), metode_bayar),
      catatan = COALESCE(p_catatan, catatan),
      financial_role_override = p_financial_role_override,
      goal_id = p_goal_id
  WHERE id = p_transaction_id
    AND user_id = v_user_id;

  RETURN pg_catalog.jsonb_build_object(
    'transaction_id', p_transaction_id,
    'old_account_id', v_old_account_id,
    'old_account_balance', CASE WHEN v_old_account_id = p_account_id THEN v_new_acc_new_saldo ELSE v_old_acc_new_saldo END,
    'new_account_id', p_account_id,
    'new_account_balance', v_new_acc_new_saldo,
    'category_id', v_category_id,
    'goal_id', p_goal_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_transaction_atomic(
  UUID, VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type, UUID
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.update_transaction_atomic(
  UUID, VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type, UUID
) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
