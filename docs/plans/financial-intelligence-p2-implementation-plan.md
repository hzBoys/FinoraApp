# Finora Financial Intelligence P2 — Implementation Plan

**Target Branch:** `feature/financial-intelligence-p1` (or dedicated `feature/financial-intelligence-p2`)  
**Target Database:** Isolated Finora-Dev (`xlzwbptcxwneaecwqfzh`, PostgreSQL 17.6)  
**Scope:** P2 Goal-Based Intelligence (Multi-Goal System, Deterministic Progress, Goal Projections, Safe-to-Spend Integration, Constraint Collision)  
**Pre-requisite Gate:** `PRE_WRITE_DB_APPROVAL` for any SQL writes.

---

## 1. Resolved Invariants & Architecture Decisions

| # | Topic | Resolution / Invariant |
|---|---|---|
| 1 | **Exact RPC Bodies** | Complete, zero-placeholder implementations for `create_transaction_atomic` (11 params) and `update_transaction_atomic` (12 params). |
| 2 | **Signature Overload Safety** | Explicitly `DROP` old 10- and 11-param signatures in migration. Prevents PostgreSQL `PGRST204` / ambiguous function errors. Default `p_goal_id UUID DEFAULT NULL` preserves 100% caller compatibility. |
| 3 | **Cross-User Goal Ownership** | Evaluated and verified: Compound constraint `uq_financial_goals_id_user UNIQUE(id, user_id)` and compound FK `fk_transactions_goal_user FOREIGN KEY (goal_id, user_id) REFERENCES financial_goals(id, user_id) ON DELETE SET NULL (goal_id)`. 100% database-enforced without procedural triggers. |
| 4 | **Attribution Semantics** | Dual-layer: RPC rejects `p_jenis = 'masuk'` or conflicting `p_financial_role_override`. Derivation engine strictly ignores any non-`goal_contribution` transactions. Unattributed `goal_contribution` counts toward monthly $G_{\text{paid}}$, but does not increment individual goals. |
| 5 | **Lifecycle & Target Met** | Only `in_progress` goals count toward $G_{\text{total}}$. When `current_progress >= target_amount`, `remaining = 0`, `projected_months = 0`, `isTargetMet = true`. Continues in $G_{\text{total}}$ until user transitions status to `completed` (no hidden background DB mutations). |
| 6 | **Safe-to-Spend Compatibility** | Canonical precedence: If user has $\ge 1$ `financial_goals` records, use sum of active goals. If 0 records, fallback to legacy `financial_profiles.goal_monthly_allocation`. Zero double counting. |
| 7 | **Migration Artifact** | Executable migration SQL in `docs/financial-intelligence-p2-migration.sql` with zero placeholders, dry-run verified in PostgreSQL 17.6 with rollback. Zero DB writes executed. |

---

## 2. Builder Implementation Steps (DAG)

```
[Phase 1: Database Migration Script]
  └── docs/financial-intelligence-p2-migration.sql
       └── [GATE: PRE_WRITE_DB_APPROVAL required before execution]

[Phase 2: Types & Models]
  ├── src/models/financialGoals.ts (new)
  ├── src/models/types.ts (Tx.goal_id)
  └── src/models/financialIntelligence.ts (SafeToSpendBreakdown & Result additions)

[Phase 3: Database Services Layer]
  ├── src/services/db/goalService.ts (new CRUD service)
  └── src/services/db/transactionService.ts (goal_id mapping, 11/12-param RPC calls)

[Phase 4: Pure Calculation Engine Extensions]
  └── src/services/financialCalculationEngine.ts
       ├── calcGoalProgress (deterministic derivation)
       ├── calcGoalProjection (months, completion date, deadline status)
       ├── calcGoalsSummary (active count, G_total)
       └── computeSafeToSpend (precedence rule, constraint collision)

[Phase 5: Controller Hooks]
  ├── src/controllers/useFinancialGoals.ts (new)
  └── src/controllers/useFinancialIntelligence.ts (goals integration)

[Phase 6: UI Components & Screen Integration]
  ├── src/views/components/goals/GoalCard.tsx
  ├── src/views/components/goals/GoalListSection.tsx
  ├── src/views/components/modals/AddGoalModal.tsx
  ├── src/views/components/modals/GoalDetailModal.tsx
  ├── src/views/components/modals/ClassifyTransactionModal.tsx (goal selector)
  ├── src/views/screens/HomeScreen.tsx (goal section & collision banner)
  └── App.tsx (state wiring)

[Phase 7: QA Verification Suite]
  └── scripts/test-financial-calculation-p2.ts (assert-based test suite covering all 7 invariants)
```

---

## 3. Detailed Task Specifications for Builder

### Task 1: Database Migration
- **Artifact:** `docs/financial-intelligence-p2-migration.sql`
- **Content:**
  - Idempotent `goal_type_enum` & `goal_lifecycle_status`.
  - `financial_goals` table with compound unique constraint `(id, user_id)`.
  - RLS policies on `financial_goals`.
  - Compound FK `transactions(goal_id, user_id) -> financial_goals(id, user_id) ON DELETE SET NULL (goal_id)`.
  - Full implementations of `create_transaction_atomic` and `update_transaction_atomic` with explicit DROP of prior overloads.
- **Verification:** Run through psql in isolated transaction with ROLLBACK.

### Task 2: Models & Types
- Create `src/models/financialGoals.ts` defining `FinancialGoal`, `GoalType`, `GoalLifecycleStatus`, `DeadlineStatus`, `GoalWithProjection`, `GoalsSummary`.
- Update `Tx` in `src/models/types.ts` to include `goal_id?: string | null`.
- Update `SafeToSpendBreakdown` and `SafeToSpendResult` in `src/models/financialIntelligence.ts`.

### Task 3: Database Services
- Create `src/services/db/goalService.ts` using Supabase client with RLS.
- Update `src/services/db/transactionService.ts` to query `goal_id` and pass `p_goal_id` in atomic RPCs and direct fallbacks.

### Task 4: Pure Calculation Engine
- Extend `src/services/financialCalculationEngine.ts`:
  - `calcGoalProgress`
  - `calcGoalProjection`
  - `calcGoalsSummary`
  - Update `computeSafeToSpend` with goals parameter, precedence logic, and constraint collision detection.

### Task 5: Controller Hooks
- Implement `src/controllers/useFinancialGoals.ts` for goal lifecycle management and projection derivation.
- Update `src/controllers/useFinancialIntelligence.ts` to wire goals into Safe-to-Spend.

### Task 6: UI & Screen Integration
- Build goal display and modal components using design tokens (`#14382C`, `#52B788`, Plus Jakarta Sans).
- Add goal attribution selector in `ClassifyTransactionModal.tsx`.
- Wire `HomeScreen.tsx` with `GoalListSection` and factual constraint collision banner.

### Task 7: Verification Suite
- Create `scripts/test-financial-calculation-p2.ts` with strict assertion tests for all 7 architectural invariants.
