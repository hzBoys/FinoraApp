# Finora Financial Intelligence P2 — Technical Specification & Execution Graph

**Target Branch:** `feature/financial-intelligence-p1` (or dedicated `feature/financial-intelligence-p2`)  
**Target Database:** Isolated Finora-Dev (`xlzwbptcxwneaecwqfzh`, PostgreSQL 17.6)  
**Scope:** P2 Goal-Based Intelligence (Multi-Goal System, Deterministic Progress, Goal Projections, Safe-to-Spend Integration, Constraint Collision)  
**Strict Boundaries:** Deterministic derivation only (no mutable dual-write drift), pure TypeScript calculations, no arbitrary scoring, no external/cloud AI dependency for core math, no DB writes without `PRE_WRITE_DB_APPROVAL` gate.

---

## 1. Approved Architecture Decisions & Invariants

### 1.1 Table: `financial_goals` (1:N with users, RLS)
- Table `public.financial_goals` holds distinct financial goals per user.
- Compound unique constraint `CONSTRAINT uq_financial_goals_id_user UNIQUE (id, user_id)` is defined to support declarative compound foreign keys without procedural triggers.
- Legacy `financial_profiles` goal fields (`goal_state`, `primary_goal`, `goal_target_amount`, `goal_target_date`, `goal_monthly_allocation`) are preserved for backward compatibility and fallback.

### 1.2 Compound Foreign Key & Cross-User Goal Ownership
- To enforce 100% database-level same-user integrity without complex triggers:
  - `transactions(goal_id, user_id)` references `financial_goals(id, user_id)` via compound foreign key:
    ```sql
    CONSTRAINT fk_transactions_goal_user
      FOREIGN KEY (goal_id, user_id)
      REFERENCES public.financial_goals(id, user_id)
      ON DELETE SET NULL (goal_id)
    ```
- **PostgreSQL 17.6 Behavior & Integrity Proof:**
  1. Under SQL default `MATCH SIMPLE`, when `goal_id IS NULL`, the foreign key check is skipped. Non-goal transactions insert and update normally.
  2. When `goal_id IS NOT NULL`, PostgreSQL validates that `(transactions.goal_id, transactions.user_id)` exists in `financial_goals`. If User A attempts to link User B's goal, PostgreSQL immediately rejects the operation with error code `23503` (`foreign_key_violation`).
  3. On goal deletion, `ON DELETE SET NULL (goal_id)` specifically sets ONLY `goal_id` to `NULL`, leaving `transactions.user_id NOT NULL` completely intact and error-free.

### 1.3 Goal Attribution Semantics & Invariants
- **Dual-Layer Defense:**
  1. **RPC / DB Boundary:**
     - Reject if `p_goal_id IS NOT NULL` and `p_jenis = 'masuk'` (`Target finansial hanya dapat dikaitkan dengan transaksi pengeluaran`).
     - Reject if `p_financial_role_override IS NOT NULL AND p_financial_role_override != 'goal_contribution'` (`Target finansial hanya dapat dikaitkan dengan peran alokasi target (goal_contribution)`).
  2. **Derivation Engine (TypeScript Source of Truth):**
     - Goal progress derivation `calcGoalProgress(goal, transactions)` strictly ignores any transaction where:
       `tx.goal_id !== goal.id || tx.income || (effectiveRole !== 'goal_contribution' && tx.cat?.toLowerCase() !== 'tabungan')`
     - If a non-goal transaction has `goal_id`, it is deterministically excluded from goal progress.
- **Unattributed Goal Contributions:**
  - An unattributed goal contribution (`goal_id IS NULL`, role `'goal_contribution'`) still counts toward monthly paid allocations ($G_{\text{paid}}$) in the Safe-to-Spend formula:
    $$\text{Safe-to-Spend} = I_{\text{realized}} - E_{\text{spent}} - D_{\text{paid}} - S_{\text{paid}} - \max(G_{\text{total}}, G_{\text{paid}}) - F_{\text{spent}}$$
  - It does **not** increment any specific goal's progress.

### 1.4 Deterministic Progress & Lifecycle Invariants
- Goal progress is **never** maintained as a mutable column in `financial_goals`.
- Canonical formula:
  $$\text{current\_progress} = \text{initial\_progress} + \sum \text{valid attributed goal\_contributions}$$
- Four distinct lifecycle states: `'in_progress' | 'completed' | 'paused' | 'abandoned'`.
- **Only** `'in_progress'` goals contribute to cumulative monthly goal allocation ($G_{\text{total}}$).
- **Target Met while `in_progress`:**
  - If $\text{current\_progress} \ge \text{target\_amount}$ while `status === 'in_progress'`:
    - $\text{remaining\_target} = \max(0, \text{target\_amount} - \text{current\_progress}) = 0$.
    - $\text{progress\_percentage} = \min(100, \dots) \text{ (or displayed as 100\%)}$.
    - $\text{projected\_months} = 0$.
    - $\text{deadline\_status} = \text{'ON\_TRACK'}$.
    - `isTargetMet = true`.
    - **Safe-to-Spend Rule:** It continues contributing its `monthly_allocation` to $G_{\text{total}}$ as long as the status remains `'in_progress'`, reflecting an ongoing active budget commitment. The pure calculation engine never mutates DB status behind the user's back. In the UI, the goal is marked with a "Target Tercapai" badge, offering a one-tap action to transition status to `'completed'`, at which point its allocation is freed from $G_{\text{total}}$.

### 1.5 Projected Completion Derivation
- $\text{Remaining Target} = \max(0, \text{Target} - \text{Progress})$
- If $\text{Remaining} = 0 \rightarrow 0 \text{ months}$ (Target Met).
- If $\text{Allocation} > 0 \rightarrow \lceil \text{Remaining} / \text{Allocation} \rceil \text{ months}$.
- If $\text{Allocation} \le 0 \land \text{Remaining} > 0 \rightarrow \text{null}$ (unreachable with current monthly allocation).
- **Target Date Evaluation:**
  - If $\text{target\_date}$ is null $\rightarrow$ `NO_DEADLINE`.
  - If $\text{projected\_months}$ is null $\rightarrow$ `DELAYED`.
  - If $\text{projected\_completion\_date} \le \text{target\_date} \rightarrow$ `ON_TRACK`.
  - If $\text{projected\_completion\_date} > \text{target\_date} \rightarrow$ `DELAYED`.

### 1.6 Safe-to-Spend Integration & Backward Compatibility Precedence
- Canonical $G_{\text{total}}$ rule:
  - If user has $\ge 1$ records in `financial_goals` $\rightarrow$ $G_{\text{total}} = \sum_{\text{in\_progress}} \text{monthly\_allocation}$ (source: `'goals_table'`).
  - If user has $0$ records in `financial_goals` $\rightarrow$ fallback to legacy `financial_profiles.goal_monthly_allocation` (only if `goal_state === 'active'`, source: `'legacy_profile'`).
  - **Zero double counting:** If a user has at least one goal in `financial_goals` (even if all are paused or completed, yielding 0 allocation), the legacy profile is never consulted.

### 1.7 Constraint Collision
- Aligns with canonical P1 formula:
  $$\text{Total Planned Commitments} = E_{\text{profile}} + D_{\text{profile}} + S_{\text{profile}} + G_{\text{total}}$$
  $$\text{If } I_{\text{profile}} < \text{Total Planned Commitments}, \quad \text{Shortfall} = \text{Total Planned Commitments} - I_{\text{profile}} = \max(0, -\text{Raw})$$
- Expose explicit collision flag and factual alert in UI (no moralizing advice).

---

## 2. Database & Migration Layer

### 2.1 File: `docs/financial-intelligence-p2-migration.sql`
- **Pre-execution Gate:** `PRE_WRITE_DB_APPROVAL` required.
- **Enums:**
  - `public.goal_type_enum`: `'emergency_fund'`, `'gadget'`, `'education'`, `'travel'`, `'business_capital'`, `'skill_capital'`, `'investment_capital'`, `'asset_purchase'`, `'income_target'`, `'custom'`.
  - `public.goal_lifecycle_status`: `'in_progress'`, `'completed'`, `'paused'`, `'abandoned'`.
- **Table `public.financial_goals`:**
  - Includes `CONSTRAINT uq_financial_goals_id_user UNIQUE (id, user_id)`.
  - RLS enabled with authenticated user ownership policy.
  - Revoke all from anon; grant SELECT, INSERT, UPDATE, DELETE to authenticated and service_role.
  - Automatic `updated_at` trigger via `public.set_updated_at()`.
- **Table `public.transactions` Addition:**
  - `goal_id UUID DEFAULT NULL`
  - `CONSTRAINT fk_transactions_goal_user FOREIGN KEY (goal_id, user_id) REFERENCES public.financial_goals(id, user_id) ON DELETE SET NULL (goal_id)`
  - Partial index `idx_transactions_goal_id ON public.transactions(goal_id) WHERE goal_id IS NOT NULL`.

### 2.2 PostgreSQL Overload Safety & Existing Function Signatures
- **Current P1 Database Function Signatures (Inspected in Finora-Dev):**
  1. `create_transaction_atomic`:
     ```sql
     public.create_transaction_atomic(
       p_nama character varying,
       p_nominal numeric,
       p_jenis transaction_type,
       p_tanggal date,
       p_category_name character varying,
       p_account_id uuid,
       p_merchant character varying,
       p_metode_bayar character varying,
       p_catatan text,
       p_financial_role_override financial_role_type
     )
     ```
     (10 parameters)
  2. `update_transaction_atomic`:
     ```sql
     public.update_transaction_atomic(
       p_transaction_id uuid,
       p_nama character varying,
       p_nominal numeric,
       p_jenis transaction_type,
       p_tanggal date,
       p_category_name character varying,
       p_account_id uuid,
       p_merchant character varying,
       p_metode_bayar character varying,
       p_catatan text,
       p_financial_role_override financial_role_type
     )
     ```
     (11 parameters)
- **PostgreSQL Overload Resolution Issue:**
  - In PostgreSQL, functions with default arguments create ambiguity when multiple overloaded versions match a named parameter call.
  - If a 10-parameter function exists, and an 11-parameter function with `p_goal_id UUID DEFAULT NULL` is created without dropping the 10-parameter signature, calls from PostgREST / Supabase RPC omitting `p_goal_id` will fail with:
    `ERROR: function create_transaction_atomic(...) is not unique` (PGRST204).
- **Resolution & Proof of Caller Compatibility:**
  - The migration explicitly drops the old signatures:
    ```sql
    DROP FUNCTION IF EXISTS public.create_transaction_atomic(
      VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type
    );
    DROP FUNCTION IF EXISTS public.update_transaction_atomic(
      UUID, VARCHAR, NUMERIC, public.transaction_type, DATE, VARCHAR, UUID, VARCHAR, VARCHAR, TEXT, public.financial_role_type
    );
    ```
  - The new signatures:
    - `create_transaction_atomic` (11 parameters, trailing `p_goal_id UUID DEFAULT NULL`)
    - `update_transaction_atomic` (12 parameters, trailing `p_goal_id UUID DEFAULT NULL`)
  - Any caller omitting `p_goal_id` continues to resolve cleanly and identically because `p_goal_id` defaults to `NULL`.
  - Callers passing `p_goal_id` bind to the new parameter.
  - Return JSON preserves existing keys (`transaction_id`, `account_id`, `new_balance`, `category_id`) and adds `'goal_id'`.

---

## 3. Models & TypeScript Definitions

### 3.1 `src/models/financialGoals.ts` (New File)
```typescript
export type GoalType =
  | 'emergency_fund'
  | 'gadget'
  | 'education'
  | 'travel'
  | 'business_capital'
  | 'skill_capital'
  | 'investment_capital'
  | 'asset_purchase'
  | 'income_target'
  | 'custom';

export type GoalLifecycleStatus =
  | 'in_progress'
  | 'completed'
  | 'paused'
  | 'abandoned';

export type DeadlineStatus =
  | 'ON_TRACK'
  | 'DELAYED'
  | 'NO_DEADLINE';

export type FinancialGoal = {
  id: string;
  user_id: string;
  name: string;
  goal_type: GoalType;
  target_amount: number;
  initial_progress: number;
  target_date: string | null; // ISO YYYY-MM-DD
  monthly_allocation: number;
  status: GoalLifecycleStatus;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type GoalWithProjection = FinancialGoal & {
  current_progress: number;
  remaining_target: number;
  progress_percentage: number;
  projected_months: number | null;
  projected_completion_date: string | null;
  deadline_status: DeadlineStatus;
  attributed_transaction_count: number;
  is_target_met: boolean;
};

export type GoalInput = Omit<FinancialGoal, 'id' | 'user_id' | 'created_at' | 'updated_at'>;

export type GoalsSummary = {
  totalGoalsCount: number;
  activeGoalsCount: number;
  completedGoalsCount: number;
  pausedGoalsCount: number;
  totalMonthlyAllocation: number; // Canonical G_total (active in_progress only)
  totalTargetAmount: number;
  totalCurrentProgress: number;
};
```

### 3.2 Update `src/models/types.ts`
- Add `goal_id?: string | null;` to `Tx` interface.

### 3.3 Update `src/models/financialIntelligence.ts`
- Enhance `SafeToSpendBreakdown` to include:
  - `goalPlannedSource: 'goals_table' | 'legacy_profile';`
  - `activeGoalsCount: number;`
- Enhance `SafeToSpendResult` to include:
  - `hasConstraintCollision: boolean;`
  - `collisionShortfall: number;`

---

## 4. Database Services Layer

### 4.1 New Service: `src/services/db/goalService.ts`
- `fetchGoals(userId: string): Promise<FinancialGoal[]>`
- `createGoal(userId: string, goal: GoalInput): Promise<FinancialGoal | null>`
- `updateGoal(userId: string, goalId: string, updates: Partial<GoalInput>): Promise<boolean>`
- `deleteGoal(userId: string, goalId: string): Promise<boolean>`
- `updateGoalStatus(userId: string, goalId: string, status: GoalLifecycleStatus): Promise<boolean>`

### 4.2 Update `src/services/db/transactionService.ts`
- Update `fetchTransactions` query to select `goal_id`.
- Map `goal_id: item.goal_id ?? null` in `Tx` objects.
- Update `createTransactionAtomic` to pass `p_goal_id: tx.goal_id ?? null` to RPC.
- Update `updateTransactionAtomic` to pass `p_goal_id: tx.goal_id ?? null` to RPC.
- Update fallback direct insert to write `goal_id`.

---

## 5. Pure Calculation Engine Extensions

File: `src/services/financialCalculationEngine.ts`

### 5.1 Deterministic Goal Progress Calculation
```typescript
export function calcGoalProgress(goal: FinancialGoal, transactions: Tx[]): number {
  const attributedSum = transactions
    .filter(
      (tx) =>
        tx.goal_id === goal.id &&
        !tx.income &&
        (tx.financial_role_override === 'goal_contribution' ||
         tx.category_financial_role === 'goal_contribution' ||
         tx.resolved_financial_role === 'goal_contribution' ||
         tx.cat?.toLowerCase() === 'tabungan')
    )
    .reduce((sum, tx) => sum + tx.amount, 0);

  return goal.initial_progress + attributedSum;
}
```

### 5.2 Deterministic Goal Projection
```typescript
export function calcGoalProjection(
  goal: FinancialGoal,
  progress: number,
  referenceDate: Date = new Date()
): {
  remainingTarget: number;
  progressPercentage: number;
  projectedMonths: number | null;
  projectedCompletionDate: string | null;
  deadlineStatus: DeadlineStatus;
  isTargetMet: boolean;
} {
  const remainingTarget = Math.max(0, goal.target_amount - progress);
  const isTargetMet = progress >= goal.target_amount;
  const progressPercentage = goal.target_amount > 0
    ? Math.min(100, Math.round((progress / goal.target_amount) * 1000) / 10)
    : 100;

  if (remainingTarget === 0 || isTargetMet) {
    return {
      remainingTarget: 0,
      progressPercentage: 100,
      projectedMonths: 0,
      projectedCompletionDate: referenceDate.toISOString().slice(0, 10),
      deadlineStatus: goal.target_date ? 'ON_TRACK' : 'NO_DEADLINE',
      isTargetMet: true,
    };
  }

  if (goal.monthly_allocation <= 0) {
    return {
      remainingTarget,
      progressPercentage,
      projectedMonths: null,
      projectedCompletionDate: null,
      deadlineStatus: goal.target_date ? 'DELAYED' : 'NO_DEADLINE',
      isTargetMet: false,
    };
  }

  const projectedMonths = Math.ceil(remainingTarget / goal.monthly_allocation);

  const projDate = new Date(referenceDate);
  projDate.setMonth(projDate.getMonth() + projectedMonths);
  const projectedCompletionDate = projDate.toISOString().slice(0, 10);

  let deadlineStatus: DeadlineStatus = 'NO_DEADLINE';
  if (goal.target_date) {
    deadlineStatus = projectedCompletionDate <= goal.target_date ? 'ON_TRACK' : 'DELAYED';
  }

  return {
    remainingTarget,
    progressPercentage,
    projectedMonths,
    projectedCompletionDate,
    deadlineStatus,
    isTargetMet: false,
  };
}
```

### 5.3 Safe-to-Spend Computation Extension
- Accept optional parameter `goals?: FinancialGoal[]`.
- Precedence rule:
  - If `goals && goals.length > 0`:
    $G = \sum_{\text{in\_progress}} \text{monthly\_allocation}$
    $\text{goalPlannedSource} = \text{'goals\_table'}$
  - Else:
    $G = \text{profile.goal\_state === 'active' ? (profile.goal\_monthly\_allocation ?? 0) : 0}$
    $\text{goalPlannedSource} = \text{'legacy\_profile'}$
- Constraint collision:
  - $\text{totalPlannedCommitments} = E + D + S + G$
  - If $I < \text{totalPlannedCommitments}$:
    $\text{hasConstraintCollision} = \text{true}$
    $\text{collisionShortfall} = \text{totalPlannedCommitments} - I$

---

## 6. Execution Plan & QA Suite

### 6.1 Gate Verification
- Migration file `docs/financial-intelligence-p2-migration.sql` prepared.
- **DO NOT execute SQL writes without explicit human `PRE_WRITE_DB_APPROVAL`.**
- Fully dry-run verified in PostgreSQL 17.6 with rollback.

### 6.2 QA Suite: `scripts/test-financial-calculation-p2.ts`
- Tests all 7 invariants:
  1. Overload & signature safety assertions.
  2. Compound FK & cross-user rejection logic.
  3. Strict attribution filter (non-goal_contribution ignored, unattributed counted in G_paid but not in specific goal).
  4. Derived progress & target met status handling while in_progress.
  5. Ceil projection division and null handling.
  6. Backward compatibility precedence & zero double-counting.
  7. Constraint collision exact shortfall calculation.
