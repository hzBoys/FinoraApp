#!/bin/sh
set +x
set -eu

EXPECTED_REF='xlzwbptcxwneaecwqfzh'
FORBIDDEN_REF='ophepwhbraswwuizyssv'
EXPECTED_USER="postgres.$EXPECTED_REF"
EXPECTED_HOST='aws-1-ap-southeast-1.pooler.supabase.com'
EXPECTED_PORT='5432'
EXPECTED_DB='postgres'
EXPECTED_DB_ROLE='postgres'

P2_SQL='docs/financial-intelligence-p2-migration.sql'

fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "required command not found: $1"; }

[ -f .env.local ] || fail '.env.local not found; refusing inherited environment'
need git
need psql
need python3

# Never inherit a target or credential from the caller. Only .env.local may supply it.
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS PGAPPNAME PGSSLMODE PGCHANNELBINDING DATABASE_URL SUPABASE_URL SUPABASE_DB_URL SUPABASE_PROJECT_REF EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_ANON_KEY
set -a
# shellcheck disable=SC1091
. ./.env.local
set +a
# Ignore every libpq setting from .env.local; run_psql supplies the approved target explicitly.
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS PGAPPNAME PGSSLMODE PGCHANNELBINDING

[ -n "${DATABASE_URL:-}" ] || fail 'DATABASE_URL missing from .env.local'
case "$DATABASE_URL" in
  postgres://*|postgresql://*) ;;
  *) fail 'DATABASE_URL must use postgres:// or postgresql://' ;;
esac
case "$DATABASE_URL" in *"$FORBIDDEN_REF"*) fail "shared project ref $FORBIDDEN_REF is forbidden" ;; esac
case "${EXPO_PUBLIC_SUPABASE_URL:-}" in *"$FORBIDDEN_REF"*) fail "shared project ref $FORBIDDEN_REF is forbidden" ;; esac

url=${DATABASE_URL#postgresql://}
url=${url#postgres://}
case "$url" in *@*/*) ;; *) fail 'DATABASE_URL structure is invalid' ;; esac
userinfo=${url%%@*}
endpoint=${url#*@}
encoded_username=${userinfo%%:*}
[ "$userinfo" != "$encoded_username" ] || fail 'DATABASE_URL password is missing'
encoded_password=${userinfo#*:}
[ -n "$encoded_password" ] || fail 'DATABASE_URL password is missing'
hostport=${endpoint%%/*}
database=${endpoint#*/}
database=${database%%\?*}
case "$hostport" in *:*) ;; *) fail 'DATABASE_URL port is missing' ;; esac
host=${hostport%:*}
port=${hostport##*:}
unset DATABASE_URL SUPABASE_DB_URL url userinfo endpoint

username=$(printf '%s' "$encoded_username" | python3 -c '
import re, sys
from urllib.parse import unquote_to_bytes
value = sys.stdin.read()
if re.search(r"%(?![0-9A-Fa-f]{2})", value):
    sys.exit("invalid URL encoding in username")
try:
    decoded = unquote_to_bytes(value).decode("utf-8")
except UnicodeDecodeError:
    sys.exit("invalid URL encoding in username")
if any(c in decoded for c in "\0\r\n"):
    sys.exit("invalid decoded username")
sys.stdout.write(decoded)
') || fail 'DATABASE_URL username decoding failed'
unset encoded_username

[ "$username" = "$EXPECTED_USER" ] || fail 'unexpected pooler username'
[ "$host" = "$EXPECTED_HOST" ] || fail 'unexpected pooler host'
[ "$port" = "$EXPECTED_PORT" ] || fail 'unexpected pooler port'
[ "$database" = "$EXPECTED_DB" ] || fail 'unexpected database name'
case "${EXPO_PUBLIC_SUPABASE_URL:-}" in
  "https://$EXPECTED_REF.supabase.co"|"https://$EXPECTED_REF.supabase.co/") ;;
  *) fail 'EXPO_PUBLIC_SUPABASE_URL does not match approved project ref' ;;
esac

[ -f "$P2_SQL" ] || fail "missing migration SQL: $P2_SQL"

printf 'Target: %s@%s:%s/%s (project %s)\n' "$EXPECTED_USER" "$EXPECTED_HOST" "$EXPECTED_PORT" "$EXPECTED_DB" "$EXPECTED_REF"

tmp_dir=$(mktemp -d "${TMPDIR:-/tmp}/finora-p2.XXXXXX") || fail 'cannot create temporary directory'
cleanup() { rm -rf "$tmp_dir"; }
trap cleanup EXIT HUP INT TERM
chmod 700 "$tmp_dir"
pgpass_file="$tmp_dir/pgpass"
printf '%s' "$encoded_password" | python3 -c '
import os, re, sys
from urllib.parse import unquote_to_bytes

value = sys.stdin.read()
if re.search(r"%(?![0-9A-Fa-f]{2})", value):
    sys.exit("invalid URL encoding in password")
try:
    password = unquote_to_bytes(value).decode("utf-8")
except UnicodeDecodeError:
    sys.exit("invalid URL encoding in password")
if any(c in password for c in "\0\r\n"):
    sys.exit("invalid decoded password")
escape = lambda field: field.replace("\\", "\\\\").replace(":", "\\:")
record = ":".join(escape(field) for field in (*sys.argv[2:], password)) + "\n"
fd = os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, "w", encoding="utf-8", newline="") as output:
    output.write(record)
' "$pgpass_file" "$host" "$port" "$database" "$username" || fail 'DATABASE_URL password decoding failed'
unset encoded_password

run_psql() {
  PGHOST="$host" PGPORT="$port" PGDATABASE="$database" PGUSER="$username" \
    PGSSLMODE=require PGPASSFILE="$pgpass_file" \
    psql -X --no-psqlrc --set=ON_ERROR_STOP=1 --set=VERBOSITY=terse "$@"
}

echo "=== APPLYING P2 MIGRATION TO FINORA-DEV ==="
run_psql -f "$P2_SQL"

echo "=== RUNNING POST-MIGRATION VERIFICATION & ASSERTIONS ==="

run_psql <<'SQL'
\timing off
\pset footer off

-- 1. Schema & Table Verification
DO $$
DECLARE
  v_count int;
  v_col_count int;
  v_rls boolean;
  v_fk_count int;
  v_rpc_create int;
  v_rpc_update int;
  v_create_args text;
  v_update_args text;
  v_create_nargs int;
  v_update_nargs int;
BEGIN
  -- 1. Check goal_type_enum
  SELECT COUNT(*) INTO v_count
  FROM pg_type t
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public' AND t.typname = 'goal_type_enum';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'goal_type_enum missing';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM pg_enum e
  JOIN pg_type t ON t.oid = e.enumtypid
  WHERE t.typname = 'goal_type_enum';
  IF v_count <> 10 THEN
    RAISE EXCEPTION 'goal_type_enum expected 10 labels, found %', v_count;
  END IF;

  -- 2. Check goal_lifecycle_status
  SELECT COUNT(*) INTO v_count
  FROM pg_type t
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public' AND t.typname = 'goal_lifecycle_status';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'goal_lifecycle_status missing';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM pg_enum e
  JOIN pg_type t ON t.oid = e.enumtypid
  WHERE t.typname = 'goal_lifecycle_status';
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'goal_lifecycle_status expected 4 labels, found %', v_count;
  END IF;

  -- 3. Check public.financial_goals table & columns
  SELECT COUNT(*) INTO v_col_count
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'financial_goals'
    AND column_name IN (
      'id', 'user_id', 'name', 'goal_type', 'target_amount',
      'initial_progress', 'target_date', 'monthly_allocation',
      'status', 'notes', 'created_at', 'updated_at'
    );
  IF v_col_count <> 12 THEN
    RAISE EXCEPTION 'financial_goals columns expected 12, found %', v_col_count;
  END IF;

  -- 4. Check RLS on financial_goals
  SELECT rowsecurity INTO v_rls
  FROM pg_tables
  WHERE schemaname = 'public' AND tablename = 'financial_goals';
  IF v_rls IS NOT TRUE THEN
    RAISE EXCEPTION 'financial_goals RLS is not ENABLED';
  END IF;

  -- 5. Check transactions.goal_id column
  SELECT COUNT(*) INTO v_count
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'transactions' AND column_name = 'goal_id';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'transactions.goal_id column missing';
  END IF;

  -- 6. Check compound FK fk_transactions_goal_user
  SELECT COUNT(*) INTO v_fk_count
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  JOIN pg_namespace n ON n.oid = rel.relnamespace
  WHERE n.nspname = 'public'
    AND rel.relname = 'transactions'
    AND con.conname = 'fk_transactions_goal_user'
    AND con.contype = 'f';
  IF v_fk_count <> 1 THEN
    RAISE EXCEPTION 'compound foreign key fk_transactions_goal_user missing on transactions';
  END IF;

  -- 7. Check create_transaction_atomic signature (must be exactly 1 overload with 11 params)
  SELECT COUNT(*), pronargs, pg_get_function_identity_arguments(oid)
  INTO v_rpc_create, v_create_nargs, v_create_args
  FROM pg_proc
  WHERE pronamespace = 'public'::regnamespace AND proname = 'create_transaction_atomic'
  GROUP BY pronargs, oid;

  IF v_rpc_create <> 1 OR v_create_nargs <> 11 THEN
    RAISE EXCEPTION 'create_transaction_atomic expected exactly 1 overload with 11 params, found % overload(s) with % params', v_rpc_create, v_create_nargs;
  END IF;

  -- 8. Check update_transaction_atomic signature (must be exactly 1 overload with 12 params)
  SELECT COUNT(*), pronargs, pg_get_function_identity_arguments(oid)
  INTO v_rpc_update, v_update_nargs, v_update_args
  FROM pg_proc
  WHERE pronamespace = 'public'::regnamespace AND proname = 'update_transaction_atomic'
  GROUP BY pronargs, oid;

  IF v_rpc_update <> 1 OR v_update_nargs <> 12 THEN
    RAISE EXCEPTION 'update_transaction_atomic expected exactly 1 overload with 12 params, found % overload(s) with % params', v_rpc_update, v_update_nargs;
  END IF;

  RAISE NOTICE 'Schema, RLS, Enum, Compound FK, and RPC signature assertions PASSED.';
END $$;

-- 2. Detail listing of verified objects
SELECT '1. ENUMS VERIFICATION:' as check;
SELECT t.typname, array_agg(e.enumlabel ORDER BY e.enumsortorder) as labels
FROM pg_type t
JOIN pg_enum e ON e.enumtypid = t.oid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public' AND t.typname IN ('goal_type_enum', 'goal_lifecycle_status')
GROUP BY t.typname
ORDER BY t.typname;

SELECT '2. FINANCIAL_GOALS COLUMNS:' as check;
SELECT column_name, data_type, udt_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'financial_goals'
ORDER BY ordinal_position;

SELECT '3. RLS STATUS ON ALL CORE TABLES:' as check;
SELECT tablename,
  CASE WHEN rowsecurity THEN 'ENABLED' ELSE 'DISABLED' END as rls_status
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'users', 'accounts', 'categories', 'transactions',
    'scan_results', 'budgets', 'recommendations', 'financial_profiles',
    'financial_goals'
  )
ORDER BY tablename;

SELECT '4. COMPOUND FK AND UNIQUE CONSTRAINTS:' as check;
SELECT conname, contype, pg_get_constraintdef(oid) as definition
FROM pg_constraint
WHERE conrelid IN ('public.financial_goals'::regclass, 'public.transactions'::regclass)
  AND conname IN ('uq_financial_goals_id_user', 'fk_transactions_goal_user')
ORDER BY conname;

SELECT '5. RPC FUNCTION SIGNATURES IN PG_PROC:' as check;
SELECT p.proname, p.pronargs, pg_get_function_identity_arguments(p.oid) as arguments
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('create_transaction_atomic', 'update_transaction_atomic')
ORDER BY p.proname;

SELECT '6. PRESERVATION OF EXISTING P0/P1 DATA:' as check;
SELECT 'users' as tbl, count(*) as row_count FROM users
UNION ALL SELECT 'transactions', count(*) FROM transactions
UNION ALL SELECT 'accounts', count(*) FROM accounts
UNION ALL SELECT 'categories', count(*) FROM categories
UNION ALL SELECT 'financial_profiles', count(*) FROM financial_profiles
UNION ALL SELECT 'budgets', count(*) FROM budgets
UNION ALL SELECT 'recommendations', count(*) FROM recommendations
UNION ALL SELECT 'scan_results', count(*) FROM scan_results
ORDER BY tbl;

-- 3. Functional Invariant Verification & Negative Testing
DO $$
DECLARE
  v_u1 uuid;
  v_u2 uuid;
  v_g1 uuid;
  v_tx_result jsonb;
  v_failed boolean;
  v_err_msg text;
  v_err_code text;
BEGIN
  -- Grab two distinct real users from the database
  SELECT id INTO v_u1 FROM users ORDER BY id LIMIT 1;
  SELECT id INTO v_u2 FROM users WHERE id <> v_u1 ORDER BY id LIMIT 1;

  IF v_u1 IS NULL OR v_u2 IS NULL THEN
    RAISE EXCEPTION 'Need at least 2 users for negative tests';
  END IF;

  -- Setup: Create a temporary goal for User 1
  INSERT INTO public.financial_goals (
    user_id, name, goal_type, target_amount, initial_progress, monthly_allocation, status
  ) VALUES (
    v_u1, 'Test Goal U1', 'emergency_fund', 10000000, 0, 500000, 'in_progress'
  ) RETURNING id INTO v_g1;

  -- Test A (Negative): Transaction with p_jenis = 'masuk' and goal_id should fail
  v_failed := false;
  BEGIN
    -- Impersonate User 1 via session config
    PERFORM set_config('request.jwt.claim.sub', v_u1::text, true);

    PERFORM public.create_transaction_atomic(
      p_nama => 'Test Masuk with Goal',
      p_nominal => 500000,
      p_jenis => 'masuk',
      p_tanggal => CURRENT_DATE,
      p_category_name => 'Pemasukan',
      p_financial_role_override => 'income',
      p_goal_id => v_g1
    );
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
    v_err_msg := SQLERRM;
  END;

  IF NOT v_failed OR v_err_msg NOT LIKE '%Target finansial hanya dapat dikaitkan dengan transaksi pengeluaran%' THEN
    RAISE EXCEPTION 'Negative Test A failed: expected income + goal rejection, got err: %', v_err_msg;
  END IF;

  -- Test B (Negative): Transaction with non-goal_contribution role and goal_id should fail
  v_failed := false;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_u1::text, true);

    PERFORM public.create_transaction_atomic(
      p_nama => 'Test Flexible with Goal',
      p_nominal => 100000,
      p_jenis => 'keluar',
      p_tanggal => CURRENT_DATE,
      p_category_name => 'Belanja',
      p_financial_role_override => 'flexible',
      p_goal_id => v_g1
    );
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
    v_err_msg := SQLERRM;
  END;

  IF NOT v_failed OR v_err_msg NOT LIKE '%Target finansial hanya dapat dikaitkan dengan transaksi yang memiliki peran alokasi target (goal_contribution)%' THEN
    RAISE EXCEPTION 'Negative Test B failed: expected non-goal_contribution rejection, got err: %', v_err_msg;
  END IF;

  -- Test C (Negative): Cross-user goal attribution via RPC (User 2 attempts to use User 1 goal)
  v_failed := false;
  BEGIN
    PERFORM set_config('request.jwt.claim.sub', v_u2::text, true);

    PERFORM public.create_transaction_atomic(
      p_nama => 'Test Cross-user Goal',
      p_nominal => 100000,
      p_jenis => 'keluar',
      p_tanggal => CURRENT_DATE,
      p_category_name => 'Belanja',
      p_financial_role_override => 'goal_contribution',
      p_goal_id => v_g1
    );
  EXCEPTION WHEN OTHERS THEN
    v_failed := true;
    v_err_msg := SQLERRM;
  END;

  IF NOT v_failed OR v_err_msg NOT LIKE '%Target finansial tidak ditemukan atau bukan milik pengguna%' THEN
    RAISE EXCEPTION 'Negative Test C failed: expected cross-user RPC rejection, got err: %', v_err_msg;
  END IF;

  -- Test D (Negative): Direct SQL insert cross-user compound FK violation
  v_failed := false;
  BEGIN
    INSERT INTO public.transactions (
      user_id, nama, nominal, jenis, tanggal, merchant, metode_bayar, goal_id, financial_role_override
    ) VALUES (
      v_u2, 'Direct Cross-user FK test', 100000, 'keluar', CURRENT_DATE, 'Merchant', 'Bank', v_g1, 'goal_contribution'
    );
  EXCEPTION WHEN foreign_key_violation THEN
    v_failed := true;
    v_err_code := SQLSTATE;
  END;

  IF NOT v_failed OR v_err_code <> '23503' THEN
    RAISE EXCEPTION 'Negative Test D failed: expected 23503 foreign_key_violation on compound FK, got %', v_err_code;
  END IF;

  -- Test E (Positive): Valid goal contribution transaction by User 1
  PERFORM set_config('request.jwt.claim.sub', v_u1::text, true);
  v_tx_result := public.create_transaction_atomic(
    p_nama => 'Valid Tabungan Goal',
    p_nominal => 250000,
    p_jenis => 'keluar',
    p_tanggal => CURRENT_DATE,
    p_category_name => 'Belanja',
    p_financial_role_override => 'goal_contribution',
    p_goal_id => v_g1
  );

  IF (v_tx_result->>'goal_id')::uuid <> v_g1 THEN
    RAISE EXCEPTION 'Positive Test E failed: goal_id not returned in tx_result: %', v_tx_result;
  END IF;

  -- Test F: Verify Compound FK ON DELETE SET NULL (goal_id) behavior
  DELETE FROM public.financial_goals WHERE id = v_g1;

  IF EXISTS (
    SELECT 1 FROM public.transactions
    WHERE id = (v_tx_result->>'transaction_id')::uuid
      AND goal_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'ON DELETE SET NULL verification failed: goal_id not set to NULL upon goal deletion';
  END IF;

  -- Cleanup test transaction
  DELETE FROM public.transactions WHERE id = (v_tx_result->>'transaction_id')::uuid;

  RAISE NOTICE 'Functional Invariants and Negative Tests PASSED.';
END $$;

SQL

printf '%s\n' 'Finora-Dev P2 migration successfully applied and thoroughly verified.'
