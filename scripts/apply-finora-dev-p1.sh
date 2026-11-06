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

P1_SQL='docs/financial-intelligence-p1-migration.sql'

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

[ -f "$P1_SQL" ] || fail "missing migration SQL: $P1_SQL"

printf 'Target: %s@%s:%s/%s (project %s)\n' "$EXPECTED_USER" "$EXPECTED_HOST" "$EXPECTED_PORT" "$EXPECTED_DB" "$EXPECTED_REF"

tmp_dir=$(mktemp -d "${TMPDIR:-/tmp}/finora-p1.XXXXXX") || fail 'cannot create temporary directory'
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

# Apply migration
run_psql -f "$P1_SQL"

# Post-apply verification assertions
run_psql <<'SQL'
DO $$
DECLARE
  v_type_count int;
  v_cat_col int;
  v_tx_col int;
  v_fp_cols int;
  v_rpc_create int;
  v_rpc_update int;
BEGIN
  -- 1. Enum check
  SELECT COUNT(*) INTO v_type_count
  FROM pg_type t
  JOIN pg_namespace n ON n.oid = t.typnamespace
  WHERE n.nspname = 'public' AND t.typname IN ('financial_role_type', 'goal_state_type');

  IF v_type_count <> 2 THEN
    RAISE EXCEPTION 'enum verification failed: found % of 2 types', v_type_count;
  END IF;

  -- 2. Categories column check
  SELECT COUNT(*) INTO v_cat_col
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'categories' AND column_name = 'financial_role';

  IF v_cat_col <> 1 THEN
    RAISE EXCEPTION 'categories.financial_role column missing';
  END IF;

  -- 3. Transactions column check
  SELECT COUNT(*) INTO v_tx_col
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'transactions' AND column_name = 'financial_role_override';

  IF v_tx_col <> 1 THEN
    RAISE EXCEPTION 'transactions.financial_role_override column missing';
  END IF;

  -- 4. Financial profiles columns check
  SELECT COUNT(*) INTO v_fp_cols
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'financial_profiles'
    AND column_name IN ('monthly_safety_allocation', 'goal_state');

  IF v_fp_cols <> 2 THEN
    RAISE EXCEPTION 'financial_profiles columns verification failed: found % of 2 columns', v_fp_cols;
  END IF;

  -- 5. RPC functions check
  SELECT COUNT(*) INTO v_rpc_create
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'create_transaction_atomic';

  IF v_rpc_create <> 1 THEN
    RAISE EXCEPTION 'create_transaction_atomic RPC check failed: found % overloads', v_rpc_create;
  END IF;

  SELECT COUNT(*) INTO v_rpc_update
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'update_transaction_atomic';

  IF v_rpc_update <> 1 THEN
    RAISE EXCEPTION 'update_transaction_atomic RPC check failed: found % overloads', v_rpc_update;
  END IF;

  RAISE NOTICE 'P1 database migration assertions PASSED.';
END $$;
SQL

printf '%s\n' 'Finora-Dev P1 migration successfully applied and verified.'
