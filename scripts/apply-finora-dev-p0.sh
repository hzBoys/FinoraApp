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

BASE_SQL='docs/database-schema.sql'
PHASE1_SQL='docs/phase1-backend-fixes.sql'
P0_SQL='docs/financial-profiles-migration.sql'

fail() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || fail "required command not found: $1"; }

[ -f .env.local ] || fail '.env.local not found; refusing inherited environment'
need git
need psql
need python3
need shasum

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

verify_source() {
  file=$1 expected_blob=$2 expected_sha=$3
  [ -f "$file" ] || fail "missing source: $file"
  actual_blob=$(git rev-parse "HEAD:$file" 2>/dev/null) || fail "$file is not committed at HEAD"
  [ "$actual_blob" = "$expected_blob" ] || fail "$file HEAD blob is not approved"
  worktree_blob=$(git hash-object "$file")
  [ "$worktree_blob" = "$expected_blob" ] || fail "$file differs from committed HEAD"
  actual_sha=$(git show "HEAD:$file" | shasum -a 256 | cut -d ' ' -f 1)
  [ "$actual_sha" = "$expected_sha" ] || fail "$file SHA-256 is not approved"
}

verify_source "$BASE_SQL" '5fddbfafaf7ba03a2b2c68ff4070c0b63b2b841e' '23e913ee4fa59102f13622235f8d8f58e96cec7fcd264d52bb944c23467599a4'
verify_source "$PHASE1_SQL" '4b7134b8940eb48469d48125764cdbfb578a720e' 'fa989050352f37fe0462cd10f75789aa50f6972e3c0c283a46d3c6f7b0c9fffc'
verify_source "$P0_SQL" 'b26f73e3df50467bf606e6758e2c1dd9b1653aea' '3ae8c069c42106a6dc0f17b524268c88360a7caa381077d1a6d5b0c3f60857e7'

printf 'Target: %s@%s:%s/%s (project %s)\n' "$EXPECTED_USER" "$EXPECTED_HOST" "$EXPECTED_PORT" "$EXPECTED_DB" "$EXPECTED_REF"

tmp_dir=$(mktemp -d "${TMPDIR:-/tmp}/finora-p0.XXXXXX") || fail 'cannot create temporary directory'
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

case "${DRY_RUN:-0}" in
  1)
    # SELECT-only identity and metadata preflight. Shell validation fails closed on
    # any missing, extra, or unexpected machine-readable output.
    preflight=$(run_psql --no-align --tuples-only --field-separator='|' <<SQL
SELECT current_database(),
       current_user,
       current_user = '$EXPECTED_DB_ROLE',
       current_user NOT LIKE '%' || '$FORBIDDEN_REF' || '%',
       pg_catalog.to_regclass('auth.users') IS NOT NULL;
SQL
    ) || fail 'database preflight query failed'
    [ "$preflight" = "$EXPECTED_DB|$EXPECTED_DB_ROLE|t|t|t" ] || fail 'database identity or metadata preflight mismatch'
    printf '%s\n' 'DRY_RUN complete: environment, pinned sources, target identity, and SELECT-only preflight passed.'
    exit 0
    ;;
  0) ;;
  *) fail 'DRY_RUN must be 0 or 1' ;;
esac

# Migration files contain their own BEGIN/COMMIT. Rewrite only those pinned wrapper
# lines into psql-false branches; the approved bodies stay byte-for-byte sourced.
wrap_sql() {
  source=$1 output=$2
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      BEGIN\;|COMMIT\;)
        printf '%s\n%s\n%s\n' '\if false' "$line" '\endif'
        ;;
      *) printf '%s\n' "$line" ;;
    esac
  done < "$source" > "$output"
}
wrap_sql "$BASE_SQL" "$tmp_dir/base.sql"
wrap_sql "$PHASE1_SQL" "$tmp_dir/phase1.sql"
wrap_sql "$P0_SQL" "$tmp_dir/p0.sql"

# One connection and one outer transaction keep every lock and make every stage
# contingent on the final verification and COMMIT.
run_psql <<SQL
BEGIN TRANSACTION ISOLATION LEVEL SERIALIZABLE;
DO \$\$
BEGIN
  IF current_database() <> '$EXPECTED_DB'
     OR current_user <> '$EXPECTED_DB_ROLE'
     OR current_user LIKE '%' || '$FORBIDDEN_REF' || '%'
     OR pg_catalog.to_regclass('auth.users') IS NULL THEN
    RAISE EXCEPTION 'database identity or metadata preflight mismatch';
  END IF;
END \$\$;
LOCK TABLE auth.users IN ACCESS EXCLUSIVE MODE;
DO \$\$
DECLARE
  object_name text;
  baseline_objects constant text[] := ARRAY[
    'public.users', 'public.accounts', 'public.categories', 'public.transactions',
    'public.scan_results', 'public.budgets', 'public.recommendations'
  ];
  baseline_types constant text[] := ARRAY[
    'account_type', 'category_type', 'transaction_type', 'scan_type', 'theme_mode_type'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users) THEN
    RAISE EXCEPTION 'base requires auth.users to be empty';
  END IF;
  FOREACH object_name IN ARRAY baseline_objects LOOP
    IF pg_catalog.to_regclass(object_name) IS NOT NULL THEN
      RAISE EXCEPTION 'base object already exists: %', object_name;
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_type t
    JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public' AND t.typname = ANY (baseline_types)
  ) THEN
    RAISE EXCEPTION 'one or more baseline enum types already exist';
  END IF;
  IF pg_catalog.to_regprocedure('public.set_updated_at()') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.handle_new_user()') IS NOT NULL
     OR pg_catalog.to_regprocedure('public.resolve_email_by_username(text)') IS NOT NULL THEN
    RAISE EXCEPTION 'one or more baseline functions already exist';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgname IN ('on_auth_user_created', 'trg_users_updated_at', 'trg_accounts_updated_at')
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'one or more baseline triggers already exist';
  END IF;
END \$\$;
\i $tmp_dir/base.sql
LOCK TABLE public.users, public.accounts, public.categories, public.transactions,
  public.scan_results, public.budgets, public.recommendations IN ACCESS EXCLUSIVE MODE;
DO \$\$
DECLARE
  expected_categories constant text[] := ARRAY[
    'Belanja|gaya_hidup|bag-handle', 'Hiburan|gaya_hidup|film',
    'Makan|kebutuhan|restaurant', 'Pemasukan|tabungan|arrow-down-circle',
    'Tagihan|kebutuhan|flash', 'Transfer|kebutuhan|swap-horizontal',
    'Transportasi|kebutuhan|bus'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users) THEN RAISE EXCEPTION 'auth.users changed during base'; END IF;
  IF (SELECT count(*) FROM public.users) <> 0 OR (SELECT count(*) FROM public.accounts) <> 0
     OR (SELECT count(*) FROM public.transactions) <> 0 OR (SELECT count(*) FROM public.scan_results) <> 0
     OR (SELECT count(*) FROM public.budgets) <> 0 OR (SELECT count(*) FROM public.recommendations) <> 0 THEN
    RAISE EXCEPTION 'base non-category tables must be empty';
  END IF;
  IF (SELECT count(*) FROM public.categories) <> 7
     OR (SELECT count(*) FROM public.categories WHERE user_id IS NOT NULL) <> 0
     OR (SELECT count(*) FROM public.categories WHERE user_id IS NULL AND is_default) <> 7
     OR (SELECT count(DISTINCT pg_catalog.lower(nama_kategori)) FROM public.categories) <> 7
     OR ARRAY(
       SELECT nama_kategori || '|' || tipe::text || '|' || icon
       FROM public.categories ORDER BY nama_kategori
     ) <> expected_categories THEN
    RAISE EXCEPTION 'base must contain the exact seven system categories';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname = ANY (ARRAY['users','accounts','categories','transactions','scan_results','budgets','recommendations'])
        AND c.relkind='r' AND c.relrowsecurity) <> 7 THEN
    RAISE EXCEPTION 'base table or RLS verification failed';
  END IF;
END \$\$;
\i $tmp_dir/phase1.sql
DO \$\$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users) THEN RAISE EXCEPTION 'auth.users changed during phase1'; END IF;
  IF (SELECT count(*) FROM public.users) <> 0 OR (SELECT count(*) FROM public.accounts) <> 0
     OR (SELECT count(*) FROM public.transactions) <> 0 OR (SELECT count(*) FROM public.scan_results) <> 0
     OR (SELECT count(*) FROM public.budgets) <> 0 OR (SELECT count(*) FROM public.recommendations) <> 0
     OR (SELECT count(*) FROM public.categories) <> 7 THEN
    RAISE EXCEPTION 'phase1 changed protected row counts';
  END IF;
  IF NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema='public' AND table_name='budgets' AND column_name='category_limits' AND data_type='jsonb'
     ) OR pg_catalog.to_regprocedure('public.create_transaction_atomic(character varying,numeric,public.transaction_type,date,character varying,uuid,character varying,character varying,text)') IS NULL
     OR pg_catalog.to_regprocedure('public.delete_transaction_atomic(uuid)') IS NULL
     OR pg_catalog.to_regprocedure('public.update_transaction_atomic(uuid,character varying,numeric,public.transaction_type,date,character varying,uuid,character varying,character varying,text)') IS NULL THEN
    RAISE EXCEPTION 'phase1 schema or RPC verification failed';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_policies WHERE schemaname='public' AND tablename = ANY (
       ARRAY['users','accounts','categories','transactions','scan_results','budgets','recommendations'])) <> 12 THEN
    RAISE EXCEPTION 'phase1 policy verification failed';
  END IF;
  IF pg_catalog.has_function_privilege('public','public.handle_new_user()','EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.handle_new_user()','EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated','public.handle_new_user()','EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role','public.handle_new_user()','EXECUTE') THEN
    RAISE EXCEPTION 'phase1 function grants invalid';
  END IF;
  IF pg_catalog.to_regclass('public.financial_profiles') IS NOT NULL THEN
    RAISE EXCEPTION 'financial_profiles already exists';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
    WHERE n.nspname='public' AND t.typname = ANY (ARRAY[
      'employment_status_type','income_stability_type','risk_tolerance_type','investment_experience_type'
    ])
  ) OR pg_catalog.to_regprocedure('public.provision_financial_profile()') IS NOT NULL
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname IN (
       'trg_provision_financial_profile','trg_financial_profiles_updated_at'
     ) AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'one or more P0 objects already exist';
  END IF;
END \$\$;
\i $tmp_dir/p0.sql
DO \$\$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users) THEN RAISE EXCEPTION 'auth.users changed during P0'; END IF;
  IF (SELECT count(*) FROM public.users) <> 0 OR (SELECT count(*) FROM public.accounts) <> 0
     OR (SELECT count(*) FROM public.transactions) <> 0 OR (SELECT count(*) FROM public.scan_results) <> 0
     OR (SELECT count(*) FROM public.budgets) <> 0 OR (SELECT count(*) FROM public.recommendations) <> 0
     OR (SELECT count(*) FROM public.categories) <> 7 OR (SELECT count(*) FROM public.financial_profiles) <> 0 THEN
    RAISE EXCEPTION 'final row counts invalid';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relname = ANY (ARRAY[
        'users','accounts','categories','transactions','scan_results','budgets','recommendations','financial_profiles'
      ]) AND c.relkind='r' AND c.relrowsecurity) <> 8 THEN
    RAISE EXCEPTION 'final table or RLS verification failed';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
      WHERE n.nspname='public' AND t.typname = ANY (ARRAY[
        'account_type','category_type','transaction_type','scan_type','theme_mode_type',
        'employment_status_type','income_stability_type','risk_tolerance_type','investment_experience_type'
      ])) <> 9 THEN
    RAISE EXCEPTION 'final enum verification failed';
  END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_policies WHERE schemaname='public' AND tablename='financial_profiles'
      AND policyname='Users can manage own financial profile') <> 1 THEN
    RAISE EXCEPTION 'financial_profiles policy missing';
  END IF;
  IF pg_catalog.has_table_privilege('anon','public.financial_profiles','SELECT')
     OR NOT pg_catalog.has_table_privilege('authenticated','public.financial_profiles','SELECT,INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'financial_profiles grants invalid';
  END IF;
  IF pg_catalog.to_regprocedure('public.provision_financial_profile()') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname='trg_provision_financial_profile' AND tgrelid='public.users'::regclass AND NOT tgisinternal)
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname='trg_financial_profiles_updated_at' AND tgrelid='public.financial_profiles'::regclass AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'P0 function or triggers missing';
  END IF;
  IF pg_catalog.has_function_privilege('public','public.provision_financial_profile()','EXECUTE')
     OR pg_catalog.has_function_privilege('anon','public.provision_financial_profile()','EXECUTE')
     OR pg_catalog.has_function_privilege('authenticated','public.provision_financial_profile()','EXECUTE')
     OR NOT pg_catalog.has_function_privilege('postgres','public.provision_financial_profile()','EXECUTE')
     OR NOT pg_catalog.has_function_privilege('service_role','public.provision_financial_profile()','EXECUTE') THEN
    RAISE EXCEPTION 'P0 function grants invalid';
  END IF;
END \$\$;
COMMIT;
SQL

printf '%s\n' 'Finora-Dev baseline, phase1, and P0 applied and verified.'
