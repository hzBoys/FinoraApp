# DEF-P2-001 — Concurrency-Safe Goal Attribution Trigger DDL

**Status:** READ-ONLY final draft. Do not execute without explicit `PRE_WRITE_DB_APPROVAL`.

## Human gate packet

1. **Race confirmed — PostgreSQL 17.6, READ COMMITTED.** Without explicit category-row locking, TX-A can validate uncommitted `categories.financial_role = goal_contribution`, insert an attributed transaction, while TX-B validates an old snapshot with no TX-A transaction, changes the category to `flexible`, then both commit. READ COMMITTED hides uncommitted rows; each `VOLATILE` PL/pgSQL SQL command gets a fresh snapshot, but only after any required lock wait. Sources: [transaction isolation](https://www.postgresql.org/docs/17/transaction-iso.html), [function volatility](https://www.postgresql.org/docs/17/xfunc-volatility.html), [SPI visibility](https://www.postgresql.org/docs/17/spi-visibility.html).
2. **Chosen lock: `FOR SHARE`.** The transaction trigger executes exactly `SELECT ... FROM public.categories ... FOR SHARE`. A normal `UPDATE categories SET financial_role = ...` takes `FOR NO KEY UPDATE` because `financial_role` is not a referenced unique key; `FOR SHARE` conflicts with it. `FOR KEY SHARE` is insufficient because it does **not** conflict with `FOR NO KEY UPDATE`; `FOR UPDATE` is correct but unnecessarily stronger. Row-lock conflict matrix: [PostgreSQL 17 §13.3.2](https://www.postgresql.org/docs/17/explicit-locking.html).
3. **Race closure.** If TX-A gets `FOR SHARE` first, TX-B waits; TX-A commits, then the category trigger's fresh `VOLATILE` query sees the committed attributed transaction and rejects the role change. If TX-B gets its `FOR NO KEY UPDATE` first, TX-A waits; TX-B commits its role change, then TX-A locks and reads the new role and rejects attribution. No table lock.
4. **Category guard.** The `BEFORE UPDATE OF financial_role` trigger rejects a non-`goal_contribution` role when any attributed transaction on that category relies on the category role (`goal_id IS NOT NULL`, no transaction override). An explicit transaction-level `goal_contribution` override remains valid across a category-role change.
5. **Compound FK.** `fk_transactions_goal_user` is unchanged. Its non-null `(goal_id, user_id)` check takes a `FOR KEY SHARE` lock on the matching **`financial_goals`** row; it enforces same-user goal ownership, blocks goal deletion/key changes, and neither locks nor serializes `categories.financial_role` updates. It is complementary, not a solution to this race. Default `MATCH SIMPLE` skips it when `goal_id` is null.
6. **Function execution privileges.** PostgreSQL requires the DDL creator to have `EXECUTE` on a trigger function when creating the trigger. At DML runtime, a table trigger invokes the stored function OID without checking the DML role's direct `EXECUTE`; `authenticated` and `service_role` therefore need **no** direct grant. The functions are `SECURITY DEFINER` solely because `SELECT ... FOR SHARE` requires `UPDATE` privilege plus the `UPDATE` RLS policy; authenticated users can select global categories but cannot satisfy the existing update policy for them. Owner/RLS preflight below makes this explicit. `PUBLIC` execute is revoked in the creation transaction; no role receives an execute grant. Sources: [CREATE TRIGGER](https://www.postgresql.org/docs/17/sql-createtrigger.html), [trigger behavior](https://www.postgresql.org/docs/17/trigger-definition.html), [SELECT locking privileges](https://www.postgresql.org/docs/17/sql-select.html), [RLS command policy matrix](https://www.postgresql.org/docs/17/sql-createpolicy.html).
7. **Security boundary.** The transaction function locks and accepts only global categories or categories owned by `NEW.user_id`; it returns no category data. This prevents the `SECURITY DEFINER` read from converting the category FK into a cross-user category reference path. A null `category_id` remains valid only with an explicit `goal_contribution` override, preserving canonical role precedence.
8. **Deployment behavior.** One transaction preflights ownership/RLS, drops only the two named triggers/functions, recreates them with `VOLATILE SECURITY DEFINER SET search_path = pg_catalog`, then revokes default `PUBLIC` execute. An existing unknown dependent prevents `DROP FUNCTION`; deployment aborts rather than silently cascading.
9. **Rollback behavior.** Rollback removes only the two named triggers/functions. It does not alter P2 tables, data, RLS, indexes, or `fk_transactions_goal_user`.
10. **Required approval.** Human approval must confirm the migration window, schema/function ACL snapshot, and that the migration role owns `public.categories` and `public.transactions`; no shared/team database is in scope.

## Exact deployment SQL

```sql
-- DEF-P2-001. Execute only after PRE_WRITE_DB_APPROVAL.
BEGIN;

-- SECURITY DEFINER is required for a FOR SHARE lock on global categories:
-- authenticated may SELECT those rows but cannot satisfy the UPDATE RLS policy
-- required by SELECT FOR SHARE. Owners bypass enabled, non-forced RLS.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    WHERE c.oid IN (
      'public.categories'::pg_catalog.regclass,
      'public.transactions'::pg_catalog.regclass
    )
      AND c.relowner <> (
        SELECT r.oid
        FROM pg_catalog.pg_roles AS r
        WHERE r.rolname = current_user
      )
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '42501',
      MESSAGE = 'DEF-P2-001 requires a role owning public.categories and public.transactions';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class AS c
    WHERE c.oid IN (
      'public.categories'::pg_catalog.regclass,
      'public.transactions'::pg_catalog.regclass
    )
      AND (NOT c.relrowsecurity OR c.relforcerowsecurity)
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '55000',
      MESSAGE = 'DEF-P2-001 requires RLS enabled and not forced on categories and transactions';
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_categories_goal_attribution_role_guard
  ON public.categories;
DROP TRIGGER IF EXISTS trg_transactions_goal_attribution
  ON public.transactions;

-- No CASCADE: abort if an unreviewed object depends on either function.
DROP FUNCTION IF EXISTS public.enforce_category_goal_attribution_role();
DROP FUNCTION IF EXISTS public.enforce_transaction_goal_attribution();

CREATE FUNCTION public.enforce_transaction_goal_attribution()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_category_role public.financial_role_type;
  v_effective_role public.financial_role_type;
BEGIN
  IF NEW.goal_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.jenis <> 'keluar'::public.transaction_type THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'Target finansial hanya dapat dikaitkan dengan transaksi pengeluaran';
  END IF;

  IF NEW.category_id IS NOT NULL THEN
    -- FOR SHARE conflicts with category UPDATE's automatic FOR NO KEY UPDATE.
    SELECT c.financial_role
    INTO v_category_role
    FROM public.categories AS c
    WHERE c.id = NEW.category_id
      AND (c.user_id IS NULL OR c.user_id = NEW.user_id)
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = '23503',
        MESSAGE = 'Kategori transaksi tidak ditemukan atau bukan milik pengguna';
    END IF;
  END IF;

  IF NEW.financial_role_override IS NOT NULL THEN
    v_effective_role := NEW.financial_role_override;
  ELSIF v_category_role IS NOT NULL
    AND v_category_role <> 'unknown'::public.financial_role_type THEN
    v_effective_role := v_category_role;
  ELSIF NEW.jenis = 'masuk'::public.transaction_type THEN
    v_effective_role := 'income'::public.financial_role_type;
  ELSE
    v_effective_role := 'unknown'::public.financial_role_type;
  END IF;

  IF v_effective_role <> 'goal_contribution'::public.financial_role_type THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'Target finansial hanya dapat dikaitkan dengan transaksi yang memiliki peran alokasi target (goal_contribution)';
  END IF;

  RETURN NEW;
END;
$$;

CREATE FUNCTION public.enforce_category_goal_attribution_role()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  -- An override wins canonical role resolution, so only null overrides rely on
  -- the category role. The UPDATE already holds FOR NO KEY UPDATE on NEW.id.
  IF NEW.financial_role <> 'goal_contribution'::public.financial_role_type THEN
    PERFORM 1
    FROM public.transactions AS t
    WHERE t.category_id = NEW.id
      AND t.goal_id IS NOT NULL
      AND t.financial_role_override IS NULL
    LIMIT 1;

    IF FOUND THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        MESSAGE = 'Peran kategori tidak dapat diubah karena transaksi target yang ada bergantung pada peran goal_contribution';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- CREATE FUNCTION grants PUBLIC EXECUTE by default. Trigger invocation does
-- not need caller EXECUTE, so leave only implicit owner rights.
REVOKE ALL ON FUNCTION public.enforce_transaction_goal_attribution() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.enforce_category_goal_attribution_role() FROM PUBLIC;

CREATE TRIGGER trg_transactions_goal_attribution
BEFORE INSERT OR UPDATE OF goal_id, user_id, jenis, category_id, financial_role_override
ON public.transactions
FOR EACH ROW
EXECUTE FUNCTION public.enforce_transaction_goal_attribution();

CREATE TRIGGER trg_categories_goal_attribution_role_guard
BEFORE UPDATE OF financial_role
ON public.categories
FOR EACH ROW
WHEN (OLD.financial_role IS DISTINCT FROM NEW.financial_role)
EXECUTE FUNCTION public.enforce_category_goal_attribution_role();

COMMIT;
```

## Exact rollback SQL

```sql
-- Roll back DEF-P2-001 only. Do not run until post-deploy evidence is retained.
BEGIN;
DROP TRIGGER IF EXISTS trg_categories_goal_attribution_role_guard ON public.categories;
DROP TRIGGER IF EXISTS trg_transactions_goal_attribution ON public.transactions;
DROP FUNCTION IF EXISTS public.enforce_category_goal_attribution_role();
DROP FUNCTION IF EXISTS public.enforce_transaction_goal_attribution();
COMMIT;
```

If deployment fails before `COMMIT`, PostgreSQL rolls back the complete block. If QA fails after commit, capture the failing SQL and object definitions, run the rollback block, then amend this draft before a new gate.

## Sequential QA plan

Run only against an isolated disposable database after deployment approval. Each case uses direct SQL as the table owner or a role authorized for the fixture rows, runs inside `BEGIN; ... ROLLBACK;`, and must leave zero fixture data.

1. Create two users, one `financial_goals` row per user, and three owner categories: `goal_contribution`, `flexible`, and `unknown`.
2. Insert an outgoing transaction with the goal category and the owner's goal. Expect success.
3. Insert goal-attributed transactions that are incoming, have a `flexible`/`unknown` effective role, or have a `flexible` override. Expect `23514` each.
4. Insert a goal-attributed transaction with `financial_role_override = 'goal_contribution'` and no category. Expect success; insert with null category and no override. Expect `23514`.
5. Attempt a transaction using the second user's goal. Expect compound-FK `23503`; attempt a non-owned category with a goal. Expect trigger `23503`.
6. Update an existing attributed transaction's `jenis`, `category_id`, or `financial_role_override` to make its effective role invalid. Expect `23514`.
7. Change the used goal category's `financial_role` to `flexible`. Expect `23514`. Change a category used only by an explicit `goal_contribution` override. Expect success.
8. Verify `pg_get_triggerdef` includes exact `UPDATE OF goal_id, user_id, jenis, category_id, financial_role_override` and the category `WHEN`; verify both functions have `prosecdef = true`, `proconfig = ARRAY['search_path=pg_catalog']`, and no ACL entry granting `PUBLIC`, `anon`, `authenticated`, or `service_role` execute.

## Concurrent QA plan

Use the same committed fixture: owner goal `g`, category `c` initially `goal_contribution`, and no attributed transaction using `c`. Run in two `psql` sessions. `lock_timeout` must be at least 10 seconds; do not use `NOWAIT` or `SKIP LOCKED`.

### Case A — transaction wins the category row lock

**Session A**
```sql
BEGIN;
INSERT INTO public.transactions (
  user_id, category_id, nama, nominal, jenis, tanggal, merchant, metode_bayar, goal_id
)
SELECT g.user_id, c.id, 'DEF-P2 race A', 1, 'keluar', CURRENT_DATE, 'QA', 'QA', g.id
FROM public.financial_goals AS g
JOIN public.categories AS c ON c.user_id = g.user_id
WHERE g.name = 'DEF-P2 QA owner goal'
  AND c.nama_kategori = 'DEF-P2 QA goal';
-- Keep this transaction open after the trigger has acquired FOR SHARE.
```

**Session B**
```sql
BEGIN;
UPDATE public.categories
SET financial_role = 'flexible'::public.financial_role_type
WHERE nama_kategori = 'DEF-P2 QA goal';
-- Must block here until Session A resolves.
```

Commit Session A. Session B must resume and fail `23514`; roll back Session B. Verify the category remains `goal_contribution` and the attributed transaction exists, then delete the fixture transaction in a cleanup transaction.

### Case B — category role update wins first

**Session B**
```sql
BEGIN;
UPDATE public.categories
SET financial_role = 'flexible'::public.financial_role_type
WHERE nama_kategori = 'DEF-P2 QA goal';
-- Keep this transaction open after the category BEFORE trigger passes.
```

**Session A**
```sql
BEGIN;
INSERT INTO public.transactions (
  user_id, category_id, nama, nominal, jenis, tanggal, merchant, metode_bayar, goal_id
)
SELECT g.user_id, c.id, 'DEF-P2 race B', 1, 'keluar', CURRENT_DATE, 'QA', 'QA', g.id
FROM public.financial_goals AS g
JOIN public.categories AS c ON c.user_id = g.user_id
WHERE g.name = 'DEF-P2 QA owner goal'
  AND c.nama_kategori = 'DEF-P2 QA goal';
-- Must block on the category row.
```

Commit Session B. Session A must resume and fail `23514`; roll back Session A. Verify the category is `flexible` and no attributed transaction exists. Restore the fixture category to `goal_contribution` only after the test, or roll back Session B instead if testing the wait alone.

## References

- PostgreSQL 17: [Explicit Locking](https://www.postgresql.org/docs/17/explicit-locking.html)
- PostgreSQL 17: [Transaction Isolation](https://www.postgresql.org/docs/17/transaction-iso.html)
- PostgreSQL 17: [Data Consistency Checks](https://www.postgresql.org/docs/17/applevel-consistency.html)
- PostgreSQL 17: [Function Volatility](https://www.postgresql.org/docs/17/xfunc-volatility.html)
- PostgreSQL 17: [SPI Visibility](https://www.postgresql.org/docs/17/spi-visibility.html)
- PostgreSQL 17: [CREATE TRIGGER](https://www.postgresql.org/docs/17/sql-createtrigger.html)
- PostgreSQL 17: [CREATE POLICY](https://www.postgresql.org/docs/17/sql-createpolicy.html)
