# Finora Financial Intelligence P1 — Implementation Plan

**Target Branch:** `feature/financial-intelligence-p1`  
**Target Database:** Isolated Finora-Dev (`xlzwbptcxwneaecwqfzh`)  
**Scope:** P1 Core User Value (Safe-to-Spend & Factual Financial Position)  
**Strict Boundaries:** No P2 full goals, no Gemini dependency, no arbitrary 0–100 health score, no daily budget guidance.

---

## 1. Database & Migration Layer

### 1.1 SQL Migration: `docs/financial-intelligence-p1-migration.sql`

```sql
-- ==============================================================================
-- FINORA FINANCIAL INTELLIGENCE — P1 CORE USER VALUE MIGRATION
-- Database: Finora-Dev (xlzwbptcxwneaecwqfzh)
-- ==============================================================================

BEGIN;

-- 1. ENUM TYPES (Idempotent)
DO $$ BEGIN
  CREATE TYPE public.financial_role_type AS ENUM (
    'essential',
    'flexible',
    'debt',
    'safety',
    'goal',
    'income',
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

-- 5. ATOMIC RPC UPDATE (Backward-Compatible 10-Parameter Function)
-- Drop old 9-argument signature to prevent ambiguous function overload in PostgREST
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

COMMIT;
```

### 1.2 Migration Runner Script: `scripts/apply-finora-dev-p1.sh`
- Follows exact guardrail architecture from `scripts/apply-finora-dev-p0.sh`.
- Hard checks:
  - `EXPECTED_REF='xlzwbptcxwneaecwqfzh'`
  - `FORBIDDEN_REF='ophepwhbraswwuizyssv'`
  - Verifies `.env.local` existence and parses DB credentials via Python standard library unquote without shell leakage.
  - Applies `docs/financial-intelligence-p1-migration.sql`.
  - Runs post-apply SQL assertions:
    - `SELECT COUNT(*) FROM pg_type WHERE typname IN ('financial_role_type', 'goal_state_type');` = 2
    - `SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'categories' AND column_name = 'financial_role';` = 1
    - `SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'transactions' AND column_name = 'financial_role_override';` = 1
    - `SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'financial_profiles' AND column_name IN ('monthly_safety_allocation', 'goal_state');` = 2

---

## 2. Models & Type Definitions

### 2.1 Changes in `src/models/types.ts`

```ts
export type FinancialRole =
  | 'essential'
  | 'flexible'
  | 'debt'
  | 'safety'
  | 'goal'
  | 'income'
  | 'transfer'
  | 'unknown';

export type Category = {
  category_id: number | string;
  nama_kategori: string;
  tipe: CategoryType;
  financial_role?: FinancialRole;
};

export type Tx = {
  id: number | string;
  name: string;
  date: string;
  cat: string;
  amount: number;
  income: boolean;
  account_id?: number | string;
  merchant?: string;
  metode_bayar?: string;
  catatan?: string;
  financial_role_override?: FinancialRole | null;
  category_financial_role?: FinancialRole;
  resolved_financial_role?: FinancialRole;
};
```

### 2.2 Changes in `src/models/financialIntelligence.ts`

```ts
export type GoalState = 'unanswered' | 'no_goal' | 'active';

export type FinancialProfile = {
  id?: string;
  user_id: string;

  // Step 1 — Personal Context & Income
  employment_status: EmploymentStatus;
  monthly_income: number | null;
  income_stability: IncomeStability | null;

  // Step 2 — Expenses, Obligations, Safety
  monthly_essential_expenses: number | null;
  /** Explicit monthly debt/cicilan. null = unanswered, 0 = explicit no debt */
  monthly_debt_payments: number | null;
  emergency_fund: number | null;
  dependents: number;
  /** Explicit monthly safety allocation. null = unanswered, 0 = explicit no allocation */
  monthly_safety_allocation: number | null;

  // Step 3 — Goals
  goal_state: GoalState;
  primary_goal: string | null;
  goal_target_amount: number | null;
  goal_target_date: string | null;
  /** null = unanswered, 0 = explicit no allocation */
  goal_monthly_allocation: number | null;

  // Extended
  risk_tolerance: RiskTolerance | null;
  investment_experience: InvestmentExperience | null;
  profile_step_completed: 0 | 1 | 2 | 3;
  created_at?: string;
  updated_at?: string;
};

// Safe-to-Spend Readiness States
export type SafeToSpendReadiness =
  | 'incomplete_profile'
  | 'methodology_pending'
  | 'classification_required'
  | 'ready';

export type SafeToSpendBreakdown = {
  income: number;                 // I
  flexiblePaid: number;           // F_paid
  essentialPaid: number;          // E_paid
  debtPaid: number;               // D_paid
  safetyPaid: number;             // S_paid
  goalPaid: number;               // G_paid
  essentialPlanned: number;       // E
  debtPlanned: number;            // D
  safetyPlanned: number;          // S
  goalPlanned: number;            // G
  essentialProtected: number;     // max(E, E_paid)
  debtProtected: number;          // max(D, D_paid)
  safetyProtected: number;        // max(S, S_paid)
  goalProtected: number;          // max(G, G_paid)
  rawSafeToSpend: number;         // Raw = I - F_paid - sum(protected)
  displaySafeToSpend: number;     // max(0, Raw)
  shortfall: number;              // max(0, -Raw)
};

export type SafeToSpendResult = {
  readiness: SafeToSpendReadiness;
  amount: number | null;
  shortfall: number;
  rawAmount: number | null;
  breakdown: SafeToSpendBreakdown | null;
  unclassifiedCount: number;
  missingProfileFields: (keyof FinancialProfile)[];
  reasonText: string;
};

// Financial Position Factual Statuses
export type FinancialPositionStatus =
  | 'recorded_cash_flow_surplus'
  | 'recorded_cash_flow_deficit'
  | 'recorded_cash_flow_balanced'
  | 'partial'
  | 'incomplete';

export type FinancialPositionResult = {
  status: FinancialPositionStatus;
  label: string;
  factualStatement: string;
  observedInflow: number;
  observedOutflow: number;
  netCashFlow: number | null;
  unclassifiedSpendingCount: number;
};

export type MonthlyRoleBreakdown = {
  periodKey: string;
  incomeObserved: number;
  essentialPaid: number;
  flexiblePaid: number;
  debtPaid: number;
  safetyPaid: number;
  goalPaid: number;
  transferPaid: number;
  unknownSpending: number;
  unknownSpendingCount: number;
  directionConflictCount: number;
};
```

---

## 3. Database Services

### 3.1 `src/services/db/transactionService.ts`
1. **Query Update in `fetchTransactions(userId: string)`**:
   Select `financial_role_override` from `transactions`, and `categories ( nama_kategori, financial_role )`.
   Map each item into `Tx`:
   - `financial_role_override: item.financial_role_override ?? null`
   - `category_financial_role: catObj?.financial_role ?? 'unknown'`
   - `resolved_financial_role`: computed via pure `resolveTransactionRole(...)`
2. **RPC Invocation in `createTransactionAtomic(userId: string, tx: Tx)`**:
   Pass parameter:
   ```ts
   p_financial_role_override: tx.financial_role_override ?? null,
   ```
3. **Fallback in `createTransaction(userId: string, tx: Tx)`**:
   Include `financial_role_override: tx.financial_role_override ?? null` in direct Supabase table insert payload.

### 3.2 `src/services/db/financialProfileService.ts`
1. **Row Mapping in `rowToProfile`**:
   - `monthly_debt_payments`: `row.monthly_debt_payments !== null ? Number(row.monthly_debt_payments) : null` (no coercion to 0).
   - `monthly_safety_allocation`: `row.monthly_safety_allocation !== null ? Number(row.monthly_safety_allocation) : null`.
   - `goal_state`: `(row.goal_state as GoalState) ?? 'unanswered'`.
   - `goal_monthly_allocation`: `row.goal_monthly_allocation !== null ? Number(row.goal_monthly_allocation) : null` (no coercion to 0).
2. **Upsert Handling in `upsertProfile`**:
   Accept `monthly_safety_allocation`, `goal_state`, and allow explicit `null` vs `0` for numeric fields.
3. **Step Completion Tracking in `computeStepCompleted`**:
   - Step 1: `employment_status != null && monthly_income != null && monthly_income > 0`.
   - Step 2: `monthly_essential_expenses != null && monthly_essential_expenses > 0 && emergency_fund != null && monthly_debt_payments !== null && monthly_safety_allocation !== null`.
   - Step 3: `goal_state !== 'unanswered'` (if `'active'`, also requires `primary_goal != null && goal_monthly_allocation !== null`).

---

## 4. Pure Calculation Engine: `src/services/financialCalculationEngine.ts`

### 4.1 Pure Role Resolver: `resolveTransactionRole`
```ts
export type ResolvedRoleInfo = {
  role: FinancialRole;
  source: 'override' | 'category' | 'income_fallback' | 'unknown_fallback';
  isDirectionConflict: boolean;
  conflictDetail?: string;
};

export function resolveTransactionRole(params: {
  income: boolean;
  cat?: string;
  category_financial_role?: FinancialRole;
  financial_role_override?: FinancialRole | null;
}): ResolvedRoleInfo
```
**Precedence Rules:**
1. `override`: If `financial_role_override` is non-null and valid, use it.
2. `category`: Else if `category_financial_role` is non-null and !== `'unknown'`, use it.
3. `category_default_name`:
   - `'Pemasukan'` -> `'income'`
   - `'Transfer'` -> `'transfer'`
   - `'Makan'` | `'Transportasi'` -> `'essential'`
   - `'Belanja'` | `'Hiburan'` -> `'flexible'`
   - `'Tagihan'` -> `'unknown'`
4. `income_fallback`: Else if `params.income === true`, use `'income'`.
5. `unknown_fallback`: Else default to `'unknown'`.

**Direction Conflict Handling:**
- Transfer: Always excluded from income and spending calculations. `isDirectionConflict: false`.
- Outgoing income: If `!income && candidate === 'income'`, coerce to `'unknown'`, `isDirectionConflict: true`.
- Incoming outgoing-role: If `income && ['essential', 'flexible', 'debt', 'safety', 'goal'].includes(candidate)`, coerce to `'unknown'`, `isDirectionConflict: true`.

### 4.2 Monthly Role Aggregator: `calcMonthlyRoleBreakdown`
```ts
export function calcMonthlyRoleBreakdown(
  transactions: Tx[],
  periodKey: string
): MonthlyRoleBreakdown
```
- Filters transactions by `periodKey`.
- Resolves each transaction role.
- Excludes transfers.
- Aggregates paid amounts per role and counts unclassified transactions (`role === 'unknown' && !income`).

### 4.3 Safe-to-Spend Evaluator: `calcSafeToSpend`
```ts
export function calcSafeToSpend(
  profile: FinancialProfile | null,
  breakdown: MonthlyRoleBreakdown
): SafeToSpendResult
```
1. **Check `incomplete_profile`**:
   - `monthly_income` null or <= 0
   - `monthly_essential_expenses` null or <= 0
   - `monthly_debt_payments === null`
   - `monthly_safety_allocation === null`
   - `goal_state === 'unanswered'` (or `goal_state === 'active'` and `goal_monthly_allocation === null`)
   If any missing -> returns `readiness: 'incomplete_profile'` with list of missing fields.
2. **Check `classification_required`**:
   - If `breakdown.unknownSpendingCount > 0` -> returns `readiness: 'classification_required'`.
3. **Check `methodology_pending`**:
   - If `profile.income_stability === 'fluktuatif'` -> returns `readiness: 'methodology_pending'`.
4. **Compute `ready` state**:
   - `I = profile.monthly_income`
   - `F_paid = breakdown.flexiblePaid`
   - `E = profile.monthly_essential_expenses`
   - `E_paid = breakdown.essentialPaid`
   - `D = profile.monthly_debt_payments ?? 0`
   - `D_paid = breakdown.debtPaid`
   - `S = profile.monthly_safety_allocation ?? 0`
   - `S_paid = breakdown.safetyPaid`
   - `G = profile.goal_state === 'active' ? (profile.goal_monthly_allocation ?? 0) : 0`
   - `G_paid = breakdown.goalPaid`
   - `Raw = I - F_paid - Math.max(E, E_paid) - Math.max(D, D_paid) - Math.max(S, S_paid) - Math.max(G, G_paid)`
   - `Display = Math.max(0, Raw)`
   - `Shortfall = Math.max(0, -Raw)`

### 4.4 Financial Position Evaluator: `calcFinancialPosition`
```ts
export function calcFinancialPosition(
  profile: FinancialProfile | null,
  breakdown: MonthlyRoleBreakdown,
  hasTransactions: boolean
): FinancialPositionResult
```
- If profile income missing or `!hasTransactions` -> `'incomplete'`.
- If `breakdown.unknownSpendingCount > 0` -> `'partial'`.
- If complete:
  - `net = breakdown.incomeObserved - (breakdown.essentialPaid + breakdown.flexiblePaid + breakdown.debtPaid + breakdown.safetyPaid + breakdown.goalPaid)`
  - `net > 0` -> `'recorded_cash_flow_surplus'` ("Surplus Arus Kas")
  - `net < 0` -> `'recorded_cash_flow_deficit'` ("Defisit Arus Kas")
  - `net === 0` -> `'recorded_cash_flow_balanced'` ("Arus Kas Seimbang")
  - Strictly factual statements, zero arbitrary 0–100 score.

---

## 5. Controller Hook Layer

### 5.1 New Controller: `src/controllers/useFinancialIntelligence.ts`
```ts
export type UseFinancialIntelligenceParams = {
  userId?: string | number;
  profile: FinancialProfile | null;
  transactions: Tx[];
  accounts: Account[];
  budget: Budget;
  isLoadingProfile?: boolean;
};

export type UseFinancialIntelligenceReturn = {
  safeToSpend: SafeToSpendResult;
  financialPosition: FinancialPositionResult;
  roleBreakdown: MonthlyRoleBreakdown;
  metrics: FinancialMetrics;
  unclassifiedTransactions: Tx[];
  unclassifiedCount: number;
  isReady: boolean;
};

export function useFinancialIntelligence(
  params: UseFinancialIntelligenceParams
): UseFinancialIntelligenceReturn
```
- Composition hook consuming snapshots from existing hooks (`useTransactions`, `usePortfolio`, `useFinancialProfile`, `useBudget`).
- Zero redundant network fetches or DB calls.

### 5.2 Updates to `src/controllers/useFinancialProfile.ts`
- Update `hasSafetyData` and `hasMinimumForCalculation` to align with the nullable vs 0 contract.

---

## 6. UI Components

### 6.1 `src/views/components/modals/FinancialProfileModal.tsx`
- **Step 2 (Expenses, Debt, Safety Allocation)**:
  - Debt Section: Explicit segmented/button toggle: "Apakah kamu memiliki cicilan/hutang bulanan?" (`Tidak Ada` [saves 0] vs `Ada Cicilan` [enters input > 0]).
  - Safety Allocation Section: "Alokasi Bulanan Dana Darurat (Rp)" (null vs 0 explicit).
- **Step 3 (Goals / Target Keuangan)**:
  - Goal State selector:
    1. `Belum Ditentukan` (`unanswered`)
    2. `Tidak Ada Target Khusus Saat Ini` (`no_goal`)
    3. `Target Aktif` (`active`)
  - Target amount and monthly allocation inputs are enabled only when `goal_state === 'active'`.

### 6.2 New Component: `src/views/components/cards/FinancialOverviewCard.tsx`
- Sits on `HomeScreen` below Quick Actions.
- Tokens: Deep Forest (`#14382C`), Crisp White (`#FFFFFF`), Soft Sage (`#52B788`), Plus Jakarta Sans.
- Visual elements:
  - Header with Financial Position badge (Surplus/Defisit/Seimbang/Data Parsial).
  - Primary metric: Safe-to-Spend amount (`RpX.XXX.XXX`) or action prompt depending on readiness state.
  - Sub-label: "Aman digunakan sampai akhir bulan".
  - CTA button: "Lihat Rincian & Rumus" -> triggers `onOpenOverviewModal`.

### 6.3 New Component: `src/views/components/modals/FinancialOverviewModal.tsx`
- Bottom sheet modal explaining the calculation:
  - Step-by-step formula breakdown:
    - Pemasukan Bulanan (I)
    - Pengeluaran Fleksibel Terpakai (F_paid)
    - Komitmen Terproteksi:
      - Kebutuhan Pokok: `max(E, E_paid)`
      - Cicilan & Hutang: `max(D, D_paid)`
      - Alokasi Tabungan Darurat: `max(S, S_paid)`
      - Alokasi Target Finansial: `max(G, G_paid)`
    - Total Safe-to-Spend & Shortfall (if any).
  - Unclassified transactions section with banner if `classification_required`.

### 6.4 `src/views/screens/HomeScreen.tsx`
- Accept props from `useFinancialIntelligence`:
  - `safeToSpend: SafeToSpendResult`
  - `financialPosition: FinancialPositionResult`
  - `onOpenFinancialOverview: () => void`
  - `onOpenFinancialProfile: () => void`
- Render `FinancialOverviewCard` in main feed.

### 6.5 `App.tsx`
- Instantiate `useFinancialIntelligence` with snapshots from `financialProfile.profile`, `transactions`, `accounts`, `budget`.
- Maintain `isFinancialOverviewOpen` state.
- Render `FinancialOverviewModal`.

---

## 7. Execution Order & Safety Checkpoints for Builder

| Phase | Tasks | Safety Checkpoint |
|---|---|---|
| **Phase 1: DB Migration** | Create migration SQL & apply script `scripts/apply-finora-dev-p1.sh`. Run against Finora-Dev. | Script MUST verify `EXPECTED_REF='xlzwbptcxwneaecwqfzh'` and abort on forbidden ref. Post-apply assertions must pass. |
| **Phase 2: Types** | Update `src/models/types.ts` & `src/models/financialIntelligence.ts`. | `npx tsc --noEmit` must pass with 0 errors. |
| **Phase 3: Calculation Engine** | Add resolver, aggregator, SafeToSpend, FinancialPosition functions to `financialCalculationEngine.ts`. | Add standalone assert-based self-check test (`scripts/test-financial-calculation-p1.ts`). Pure, deterministic, zero side effects. |
| **Phase 4: DB Services** | Update `transactionService.ts` and `financialProfileService.ts`. | Backward-compatible RPC parameters. Explicit null vs 0 preserved. |
| **Phase 5: Controller Hook** | Create `useFinancialIntelligence.ts` and update `useFinancialProfile.ts`. | Clean composition hook with zero redundant queries. |
| **Phase 6: UI Components** | Update `FinancialProfileModal.tsx`, build `FinancialOverviewCard.tsx` and `FinancialOverviewModal.tsx`. | Follow design tokens and component standards. Support Dark/Light themes. |
| **Phase 7: Screen & App** | Wire into `HomeScreen.tsx` and `App.tsx`. | Verify modal triggers, tab navigation, and responsive safe area insets. |
| **Phase 8: Final Verification** | Full verification pass (`npx tsc --noEmit`, lint check, Finora-Dev smoke test). | Working tree clean, zero regressions on P0/MagicReceipt/AutoPortfolio. |
