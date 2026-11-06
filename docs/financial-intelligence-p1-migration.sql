-- ==============================================================================
-- FINORA FINANCIAL INTELLIGENCE — P1 CORE USER VALUE MIGRATION
-- Database: Finora-Dev (xlzwbptcxwneaecwqfzh)
-- ==============================================================================

BEGIN;

-- 1. ENUM TYPES (Idempotent)
DO $$ BEGIN
  CREATE TYPE public.financial_role_type AS ENUM (
    'income',
    'essential',
    'debt',
    'flexible',
    'safety_contribution',
    'goal_contribution',
    'transfer',
    'unknown'
  );
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE public.goal_state_type AS ENUM (
    'unanswered',
    'no_goal',
    'active'
  );
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- 2. CATEGORIES SCHEMA ADDITIONS
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS financial_role public.financial_role_type NOT NULL DEFAULT 'unknown';

-- Seed default financial roles for system categories (user_id IS NULL)
UPDATE public.categories
SET financial_role = 'income'
WHERE pg_catalog.lower(nama_kategori) = 'pemasukan' AND user_id IS NULL;

UPDATE public.categories
SET financial_role = 'transfer'
WHERE pg_catalog.lower(nama_kategori) = 'transfer' AND user_id IS NULL;

UPDATE public.categories
SET financial_role = 'essential'
WHERE pg_catalog.lower(nama_kategori) IN ('makan', 'transportasi') AND user_id IS NULL;

UPDATE public.categories
SET financial_role = 'flexible'
WHERE pg_catalog.lower(nama_kategori) IN ('belanja', 'hiburan') AND user_id IS NULL;

-- Tagihan explicitly mapped to unknown to require user verification/classification
UPDATE public.categories
SET financial_role = 'unknown'
WHERE pg_catalog.lower(nama_kategori) = 'tagihan' AND user_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_categories_financial_role
  ON public.categories(financial_role);

-- 3. TRANSACTIONS SCHEMA ADDITIONS
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS financial_role_override public.financial_role_type DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_transactions_role_override
  ON public.transactions(financial_role_override)
  WHERE financial_role_override IS NOT NULL;

-- 4. FINANCIAL PROFILES SCHEMA UPDATES (Null vs 0 Explicit Distinctions)
ALTER TABLE public.financial_profiles
  ADD COLUMN IF NOT EXISTS monthly_safety_allocation NUMERIC(15, 2) DEFAULT NULL CHECK (monthly_safety_allocation >= 0);

ALTER TABLE public.financial_profiles
  ADD COLUMN IF NOT EXISTS goal_state public.goal_state_type DEFAULT 'unanswered';

-- Allow explicit NULL vs 0 for monthly_debt_payments
ALTER TABLE public.financial_profiles
  ALTER COLUMN monthly_debt_payments DROP DEFAULT;
ALTER TABLE public.financial_profiles
  ALTER COLUMN monthly_debt_payments SET DEFAULT NULL;

-- Allow explicit NULL vs 0 for goal_monthly_allocation
ALTER TABLE public.financial_profiles
  ALTER COLUMN goal_monthly_allocation DROP DEFAULT;
ALTER TABLE public.financial_profiles
  ALTER COLUMN goal_monthly_allocation SET DEFAULT NULL;

-- 5. ATOMIC RPC UPDATES (Backward-Compatible 10- and 11-Parameter Functions)

-- 5.1 create_transaction_atomic
DROP FUNCTION IF EXISTS public.create_transaction_atomic(
  VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT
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
  p_financial_role_override public.financial_role_type DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID;
  v_category_id INT;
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

  -- Prefer user custom category if present, otherwise system category
  SELECT c.id INTO v_category_id
  FROM public.categories c
  WHERE pg_catalog.lower(c.nama_kategori) = pg_catalog.lower(v_target_cat_name)
    AND (c.user_id = v_user_id OR c.user_id IS NULL)
  ORDER BY (c.user_id IS NULL) ASC, c.id ASC
  LIMIT 1;

  IF v_category_id IS NULL THEN
    SELECT c.id INTO v_category_id
    FROM public.categories c
    WHERE pg_catalog.lower(c.nama_kategori) = CASE WHEN p_jenis = 'masuk' THEN 'pemasukan' ELSE 'belanja' END
      AND c.user_id IS NULL
    LIMIT 1;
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
    financial_role_override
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
    p_financial_role_override
  )
  RETURNING id INTO v_tx_id;

  RETURN pg_catalog.jsonb_build_object(
    'transaction_id', v_tx_id,
    'account_id', p_account_id,
    'new_balance', v_new_saldo,
    'category_id', v_category_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_transaction_atomic(
  VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_transaction_atomic(
  VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type
) TO authenticated, service_role;

-- 5.2 update_transaction_atomic
DROP FUNCTION IF EXISTS public.update_transaction_atomic(
  UUID, VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT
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
  p_financial_role_override public.financial_role_type DEFAULT NULL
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

  v_target_cat_name := COALESCE(
    NULLIF(pg_catalog.btrim(p_category_name), ''),
    CASE WHEN p_jenis = 'masuk' THEN 'Pemasukan' ELSE 'Belanja' END
  );

  SELECT c.id INTO v_category_id
  FROM public.categories c
  WHERE pg_catalog.lower(c.nama_kategori) = pg_catalog.lower(v_target_cat_name)
    AND (c.user_id = v_user_id OR c.user_id IS NULL)
  ORDER BY (c.user_id IS NULL) ASC, c.id ASC
  LIMIT 1;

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
      financial_role_override = p_financial_role_override
  WHERE id = p_transaction_id
    AND user_id = v_user_id;

  RETURN pg_catalog.jsonb_build_object(
    'transaction_id', p_transaction_id,
    'old_account_id', v_old_account_id,
    'old_account_balance', CASE WHEN v_old_account_id = p_account_id THEN v_new_acc_new_saldo ELSE v_old_acc_new_saldo END,
    'new_account_id', p_account_id,
    'new_account_balance', v_new_acc_new_saldo,
    'category_id', v_category_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_transaction_atomic(
  UUID, VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type
) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.update_transaction_atomic(
  UUID, VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type
) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
