#!/bin/sh
set +x
set -eu

EXPECTED_REF='xlzwbptcxwneaecwqfzh'
FORBIDDEN_REF='ophepwhbraswwuizyssv'
EXPECTED_USER="postgres.$EXPECTED_REF"
EXPECTED_HOST='aws-1-ap-southeast-1.pooler.supabase.com'
EXPECTED_PORT='5432'
EXPECTED_DB='postgres'

fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "required command not found: $1"; }

[ -f .env.local ] || fail '.env.local not found; refusing inherited environment'
need git
need psql
need python3

unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGPASSWORD PGPASSFILE PGSERVICE PGSERVICEFILE PGOPTIONS PGAPPNAME PGSSLMODE PGCHANNELBINDING DATABASE_URL SUPABASE_URL SUPABASE_DB_URL SUPABASE_PROJECT_REF EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_ANON_KEY
set -a
# shellcheck disable=SC1091
. ./.env.local
set +a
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

printf 'Target: %s@%s:%s/%s (project %s)\n' "$EXPECTED_USER" "$EXPECTED_HOST" "$EXPECTED_PORT" "$EXPECTED_DB" "$EXPECTED_REF"

tmp_dir=$(mktemp -d "${TMPDIR:-/tmp}/finora-p1-qa.XXXXXX") || fail 'cannot create temporary directory'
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

echo "=== RUNNING READ-ONLY P1 SCHEMA & DATA VERIFICATIONS ==="

run_psql <<'SQL'
\timing off
\pset footer off

SELECT '1. FINANCIAL ROLE TYPE ENUM LABELS:' as check;
SELECT enumlabel
FROM pg_enum e
JOIN pg_type t ON t.oid = e.enumtypid
WHERE t.typname = 'financial_role_type'
ORDER BY enumsortorder;

SELECT '2. GOAL STATE TYPE ENUM LABELS:' as check;
SELECT enumlabel
FROM pg_enum e
JOIN pg_type t ON t.oid = e.enumtypid
WHERE t.typname = 'goal_state_type'
ORDER BY enumsortorder;

SELECT '3. CATEGORIES & TRANSACTIONS & PROFILES SCHEMA COLUMNS:' as check;
SELECT table_name, column_name, data_type, udt_name, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    (table_name = 'categories' AND column_name = 'financial_role') OR
    (table_name = 'transactions' AND column_name = 'financial_role_override') OR
    (table_name = 'financial_profiles' AND column_name IN ('monthly_safety_allocation', 'goal_state', 'monthly_debt_payments', 'goal_monthly_allocation'))
  )
ORDER BY table_name, column_name;

SELECT '4. CANONICAL SYSTEM CATEGORIES BACKFILL:' as check;
SELECT nama_kategori, tipe, financial_role
FROM categories
WHERE user_id IS NULL
ORDER BY nama_kategori;

SELECT '5. TAGIHAN CLASSIFICATION CHECK (MUST BE unknown, NOT essential/debt):' as check;
SELECT nama_kategori, financial_role,
  CASE
    WHEN financial_role = 'unknown' THEN 'PASS: unknown'
    ELSE 'FAIL: not unknown'
  END AS status
FROM categories
WHERE pg_catalog.lower(nama_kategori) = 'tagihan' AND user_id IS NULL;

SELECT '6. ROW LEVEL SECURITY (RLS) ON ALL 8 CORE TABLES:' as check;
SELECT tablename,
  CASE WHEN rowsecurity THEN 'ENABLED' ELSE 'DISABLED' END as rls_status
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'users', 'accounts', 'categories', 'transactions',
    'scan_results', 'budgets', 'recommendations', 'financial_profiles'
  )
ORDER BY tablename;

SELECT '7. RPC FUNCTION SIGNATURES:' as check;
SELECT p.proname, pg_get_function_identity_arguments(p.oid) as arguments
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname IN ('create_transaction_atomic', 'update_transaction_atomic')
ORDER BY p.proname;

SQL

echo "=== VERIFICATION COMPLETED CLEANLY ==="
