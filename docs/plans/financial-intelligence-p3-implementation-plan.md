# Finora Financial Intelligence P3 — Insight Engine Plan

**Target branch:** `feature/financial-intelligence-p1`  
**Scope:** pure deterministic runtime insight engine and Home-only Finora Insights UI.  
**Hard boundaries:** no database/schema/migration/persistence, Gemini/AI, notification, lifecycle history, cooldown, seen/dismissed state, Insight Center, or changes to P0–P2 calculations.

## 1. Resolved methodology

P3 answers only **what matters now** from the current P1/P2 snapshots. It does not compare prior runs, infer novelty, claim an insight is new/reopened/worsening, or prescribe how surplus must be used.

### 1.1 Allowed insight types

```ts
export type InsightType =
  | 'financial_profile_incomplete'
  | 'transaction_classification_required'
  | 'safe_to_spend_shortfall'
  | 'recorded_cash_flow_deficit'
  | 'goal_delayed'
  | 'goal_unprojectable'
  | 'goal_target_reached'
  | 'recorded_cash_flow_surplus';

export type InsightGroup = 'needs_attention' | 'opportunity' | 'progress';

export type InsightPriorityFamily =
  | 'data_readiness'
  | 'commitment_capacity'
  | 'recorded_financial_flow'
  | 'goal_viability'
  | 'progress_positive_current_state';
```

| Type | Group | Family | Exact current-state predicate | Subject |
|---|---|---|---|---|
| `financial_profile_incomplete` | Needs Attention | `data_readiness` | `safeToSpend.status === 'incomplete_profile'` | global |
| `transaction_classification_required` | Needs Attention | `data_readiness` | `unclassifiedCount > 0` | global |
| `safe_to_spend_shortfall` | Needs Attention | `commitment_capacity` | `safeToSpend.status === 'ready' && safeToSpend.shortfall > 0` | global |
| `recorded_cash_flow_deficit` | Needs Attention | `recorded_financial_flow` | `financialPosition.status === 'recorded_cash_flow_deficit' && financialPosition.netCashFlow < 0` | global |
| `goal_delayed` | Needs Attention | `goal_viability` | goal is `in_progress`, not target-met, has `projected_months !== null`, has `deadline_status === 'DELAYED'` | goal |
| `goal_unprojectable` | Needs Attention | `goal_viability` | goal is `in_progress`, not target-met, `projected_months === null` | goal |
| `goal_target_reached` | Progress | `progress_positive_current_state` | goal is `in_progress` and `is_target_met === true` | goal |
| `recorded_cash_flow_surplus` | Opportunity | `progress_positive_current_state` | `financialPosition.status === 'recorded_cash_flow_surplus' && financialPosition.netCashFlow > 0` | global |

`recorded_cash_flow_surplus` states only the recorded amount. It must never recommend allocation, investment, spending, or saving action.

### 1.2 Explicit distinction: shortfall vs recorded deficit

- `safe_to_spend_shortfall` is a **commitment-capacity** result from P1 Safe-to-Spend: `safeToSpend.shortfall`. It can occur with a recorded surplus because declared commitments exceed capacity.
- `recorded_cash_flow_deficit` is an **observed-flow** result from P1 Financial Position: `financialPosition.netCashFlow < 0`. It can occur without a Safe-to-Spend result.
- They are separate candidates, use their original source values, and may both appear when independently true.

### 1.3 Suppression rules

Detection is exhaustive; suppression is deterministic and only removes claims unsupported by current data:

1. `financial_profile_incomplete` does **not** suppress `transaction_classification_required`, recorded-flow, or goal facts. It suppresses `safe_to_spend_shortfall` naturally because Safe-to-Spend is not `ready`.
2. `transaction_classification_required` does **not** suppress `financial_profile_incomplete`, goal facts, or a fully computed Safe-to-Spend shortfall. It suppresses recorded-flow candidates because `FinancialPosition` is `partial`, not deficit/surplus.
3. A target-met goal suppresses that same goal's `goal_delayed` and `goal_unprojectable` candidates.
4. A non-`in_progress` goal produces no P3 goal candidate. P2's completed/paused/abandoned lifecycle remains visible only in its existing UI.
5. Candidate de-duplication key is `${type}:${subjectId}`. The pure engine emits at most one candidate for each key.
6. No other cross-type suppression applies. Home's maximum-three selection is prioritization, not dismissal or persistence.

## 2. Exact TypeScript contract

Create `src/models/financialInsights.ts`.

```ts
import {
  FinancialPositionResult,
  SafeToSpendResult,
} from './financialIntelligence';
import { GoalWithProjection } from './financialGoals';

export type InsightType =
  | 'financial_profile_incomplete'
  | 'transaction_classification_required'
  | 'safe_to_spend_shortfall'
  | 'recorded_cash_flow_deficit'
  | 'goal_delayed'
  | 'goal_unprojectable'
  | 'goal_target_reached'
  | 'recorded_cash_flow_surplus';

export type InsightGroup = 'needs_attention' | 'opportunity' | 'progress';

export type InsightPriorityFamily =
  | 'data_readiness'
  | 'commitment_capacity'
  | 'recorded_financial_flow'
  | 'goal_viability'
  | 'progress_positive_current_state';

export type InsightSubject =
  | { kind: 'global'; id: 'current_period' }
  | { kind: 'goal'; id: string; name: string };

export type InsightMetric = {
  label: string;
  amount?: number;
  count?: number;
  periodKey?: string;
};

export type FinoraInsight = {
  id: `${InsightType}:${string}`;
  type: InsightType;
  group: InsightGroup;
  priorityFamily: InsightPriorityFamily;
  subject: InsightSubject;
  title: string;
  body: string;
  metric: InsightMetric;
};

export type FinancialInsightFacts = {
  periodKey: string;
  safeToSpend: Pick<SafeToSpendResult, 'status' | 'shortfall' | 'missingProfileFields'>;
  financialPosition: Pick<
    FinancialPositionResult,
    'status' | 'netCashFlow' | 'observedInflow' | 'observedOutflow'
  >;
  unclassifiedCount: number;
  goals: readonly Pick<
    GoalWithProjection,
    | 'id'
    | 'name'
    | 'status'
    | 'is_target_met'
    | 'deadline_status'
    | 'projected_months'
    | 'target_date'
    | 'current_progress'
    | 'target_amount'
  >[];
};

export type BuildFinancialInsightFactsInput = {
  periodKey: string;
  safeToSpend: SafeToSpendResult;
  financialPosition: FinancialPositionResult;
  unclassifiedCount: number;
  goals: readonly GoalWithProjection[];
};

export type FinancialInsightResult = {
  candidates: readonly FinoraInsight[];
  homeInsights: readonly FinoraInsight[];
};
```

`FinancialInsightFacts` is the only input accepted by the detection engine. It retains no transactions, user ID, database row, hook, clock, or mutable state. `periodKey` comes from the existing `roleBreakdown.periodKey`, not a second date lookup.

## 3. Pure runtime implementation

### 3.1 `src/services/financialInsightFacts.ts` — new

Export one pure adapter:

```ts
export function buildFinancialInsightFacts(
  input: BuildFinancialInsightFactsInput
): FinancialInsightFacts;
```

Rules:

- Copy only the contract fields above.
- Clamp `unclassifiedCount` to `Math.max(0, input.unclassifiedCount)`.
- Preserve financial amounts exactly; do not round or recompute P1/P2 results.
- Copy goals into minimal immutable-shaped records. Do not fetch, mutate, sort, or calculate projections here.

### 3.2 `src/services/financialInsightEngine.ts` — new

Export only pure functions:

```ts
export function detectFinancialInsights(
  facts: FinancialInsightFacts
): FinoraInsight[];

export function suppressFinancialInsights(
  candidates: readonly FinoraInsight[],
  facts: FinancialInsightFacts
): FinoraInsight[];

export function prioritizeFinancialInsights(
  candidates: readonly FinoraInsight[],
  limit?: number
): FinoraInsight[];

export function computeFinancialInsights(
  facts: FinancialInsightFacts
): FinancialInsightResult;
```

`computeFinancialInsights` is exactly:

```ts
const candidates = detectFinancialInsights(facts);
const suppressed = suppressFinancialInsights(candidates, facts);
return { candidates: suppressed, homeInsights: prioritizeFinancialInsights(suppressed, 3) };
```

No React, I/O, storage, `Date`, randomness, or Gemini import is permitted in either service.

### 3.3 Deterministic user-facing copy

Copy belongs in the engine so the same fact always has the same user-facing content. Use the existing Rupiah formatter if one exists; otherwise add one local pure `formatRupiah(amount: number): string` using `toLocaleString('id-ID')`. Never use the device date or relative-time phrasing.

| Type | Title | Body template |
|---|---|---|
| `financial_profile_incomplete` | `Lengkapi profil keuangan` | `Lengkapi data profil keuangan untuk menghitung batas aman belanja.` |
| `transaction_classification_required` | `Klasifikasikan transaksi` | `${count} transaksi pengeluaran perlu diklasifikasikan agar perhitungan finansial lebih lengkap.` |
| `safe_to_spend_shortfall` | `Komitmen melebihi kapasitas` | `Komitmen dan pengeluaran bulan ini melampaui batas aman sebesar ${rupiah(shortfall)}.` |
| `recorded_cash_flow_deficit` | `Defisit arus kas tercatat` | `Pengeluaran tercatat bulan ini melebihi pemasukan sebesar ${rupiah(abs(netCashFlow))}.` |
| `goal_delayed` | `Target ${goal.name} berpotensi terlambat` | `Proyeksi penyelesaian saat ini melewati target ${goal.target_date}.` |
| `goal_unprojectable` | `Target ${goal.name} belum dapat diproyeksikan` | `Alokasi bulanan saat ini belum cukup untuk menghitung waktu pencapaian target.` |
| `goal_target_reached` | `Target ${goal.name} tercapai` | `Progres target telah mencapai ${rupiah(goal.target_amount)}.` |
| `recorded_cash_flow_surplus` | `Surplus arus kas tercatat` | `Pemasukan tercatat bulan ini melebihi pengeluaran sebesar ${rupiah(netCashFlow)}.` |

Goal names are rendered as text by React Native; no markup or rich text is accepted. `goal_delayed` renders the ISO target date supplied by P2. Do not localize it in P3; date display localization is a presentational concern if later requested.

## 4. Exact prioritization and tie-break policy

Sort ascending by this tuple. The comparator must be total and must not depend on input order.

1. **Family rank:** `data_readiness = 1`, `commitment_capacity = 2`, `recorded_financial_flow = 3`, `goal_viability = 4`, `progress_positive_current_state = 5`.
2. **Type rank within its family:**
   - data readiness: `financial_profile_incomplete = 1`, `transaction_classification_required = 2`
   - commitment capacity: `safe_to_spend_shortfall = 1`
   - recorded financial flow: `recorded_cash_flow_deficit = 1`, `recorded_cash_flow_surplus = 2`
   - goal viability: `goal_delayed = 1`, `goal_unprojectable = 2`
   - progress/positive: `goal_target_reached = 1`, `recorded_cash_flow_surplus = 2`
3. **Same-type impact rank:**
   - `safe_to_spend_shortfall`: larger `metric.amount` first.
   - `recorded_cash_flow_deficit` and `recorded_cash_flow_surplus`: larger absolute `metric.amount` first.
   - `transaction_classification_required`: larger `metric.count` first (one global candidate today).
   - `goal_delayed`: earlier non-null `subject goal.target_date` first, lexicographically as `YYYY-MM-DD`.
   - `goal_unprojectable`: ascending `subject.id`.
   - `goal_target_reached`: larger `metric.amount` first, then goal ID.
   - `financial_profile_incomplete`: no same-type impact rank.
4. **Stable final tie-break:** ascending `insight.id` by code-unit string comparison (`a.id < b.id ? -1 : a.id > b.id ? 1 : 0`).

Important: `recorded_cash_flow_surplus` uses family rank 5 and type rank 2, even though it is semantically an Opportunity. Group determines presentation only; priority is defined solely by the tuple above. `prioritizeFinancialInsights(candidates, limit = 3)` returns `[]` when `limit <= 0`, otherwise the first `limit` sorted candidates. Home always calls it with `3`.

## 5. Builder task graph

```text
[1 Types]
  └─ src/models/financialInsights.ts
       ├─ [2 Facts adapter] src/services/financialInsightFacts.ts
       └─ [3 Engine] src/services/financialInsightEngine.ts
            ├─ [4 Hook] src/controllers/useFinancialInsights.ts
            │    └─ [5 UI] AdvisorCard.tsx, HomeScreen.tsx, App.tsx
            └─ [6 Tests] scripts/test-financial-insights-p3.ts
[7 Verification] P3 + P0/P1/P2 regression commands
```

### Task 1 — contract

Create `src/models/financialInsights.ts` exactly as section 2. No changes to `financialIntelligence.ts`, `financialGoals.ts`, P0/P1/P2 models, Supabase services, SQL, or migrations.

**Check:** `npx tsc --noEmit`.

### Task 2 — facts adapter

Create `src/services/financialInsightFacts.ts` with only `buildFinancialInsightFacts`. It accepts already-derived P1/P2 outputs and returns contract-shaped facts. It must not recreate Safe-to-Spend, Financial Position, goal projection, or transaction classification.

**Check:** adapter assertion in P3 test verifies source values are preserved and no irrelevant source fields leak into facts.

### Task 3 — detector, suppressor, prioritizer

Create `src/services/financialInsightEngine.ts` using sections 1–4 verbatim. Build all allowed candidates, apply only listed suppression, produce deterministic copy, sort with an explicit comparator, and cap only through `prioritizeFinancialInsights`.

**Check:** P3 tests cover every predicate, suppression rule, both distinct deficit concepts, all group/family assignments, and an input-permutation deterministic-order assertion.

### Task 4 — composition hook

Create `src/controllers/useFinancialInsights.ts`:

```ts
export type UseFinancialInsightsParams = {
  roleBreakdown: MonthlyRoleBreakdown;
  safeToSpend: SafeToSpendResult;
  financialPosition: FinancialPositionResult;
  unclassifiedCount: number;
  goals: readonly GoalWithProjection[];
};

export function useFinancialInsights(
  params: UseFinancialInsightsParams
): FinancialInsightResult;
```

Use `useMemo` around `buildFinancialInsightFacts` and `computeFinancialInsights`. `periodKey` must be `roleBreakdown.periodKey`. This hook makes zero network/database calls and does not add a store.

**Check:** review dependency array; all five input snapshots participate.

### Task 5 — Home-only UI integration

Modify existing components only:

1. `src/views/components/cards/AdvisorCard.tsx`
   - Extend props with optional `insights?: readonly FinoraInsight[]`.
   - When `insights` is supplied, render heading **Finora Insights**, then up to three compact items grouped in priority order with the group label: **Perlu Perhatian**, **Peluang**, or **Progres**.
   - Render `title` and `body` only. Do not render the Gemini refresh button in insights mode. Preserve existing Smart Advisor behavior when `insights` is omitted.
2. `src/views/screens/HomeScreen.tsx`
   - Add optional `insights?: readonly FinoraInsight[]` prop.
   - Replace the present Smart Advisor section only when `insights` is supplied. Keep the existing AdvisorCard as its container; do not add an Insight Center, a tab, navigation, CTA, or new modal.
3. `App.tsx`
   - Call `useFinancialInsights` from existing P1/P2 snapshots after `financialIntelligence` and `financialGoals` are available.
   - Pass `homeInsights` to `HomeScreen`.
   - Keep existing Gemini budget advisor state and refresh function untouched; P3 does not invoke it.

Use existing theme/colors, `FONT`, 16px card radius, 44px minimum touch targets if an interaction is introduced. P3 needs no interaction, so items are static `View`s.

**Check:** Home shows no more than three items, group labels reflect each item, and no P3 UI path calls Gemini.

### Task 6 — deterministic tests

Create `scripts/test-financial-insights-p3.ts` with the existing project assert-object style. Freeze all fixture values; no `new Date()`, `Math.random()`, network, or database.

Minimum assertions:

1. one candidate for each of the eight allowed types;
2. no candidate for unsupported P3 roadmap event types;
3. profile-incomplete plus classification-required coexist; shortfall absent while not ready;
4. classification-required suppresses surplus/deficit via partial Financial Position;
5. target-met goal suppresses its delayed/unprojectable candidates;
6. non-`in_progress` goals create no candidate;
7. Safe-to-Spend shortfall and recorded deficit coexist and retain distinct amounts;
8. surplus has only factual copy, with no allocation/prescription wording;
9. deterministic priority tuple, including date/amount/ID ties and permuted input;
10. Home selection returns exactly three highest-priority candidates; `limit <= 0` returns none.

Suggested run command, matching current self-check style:

```sh
npx ts-node --compiler-options '{"module":"commonjs","skipLibCheck":true,"types":["node"]}' scripts/test-financial-insights-p3.ts
```

### Task 7 — regression verification

Run, report each result exactly, and do not change unrelated code to make a check green:

```sh
npx tsc --noEmit
npx expo lint
npx ts-node --compiler-options '{"module":"commonjs","skipLibCheck":true,"types":["node"]}' scripts/test-financial-calculation-p1.ts
npx ts-node --compiler-options '{"module":"commonjs","skipLibCheck":true,"types":["node"]}' scripts/test-financial-calculation-p2.ts
npx ts-node --compiler-options '{"module":"commonjs","skipLibCheck":true,"types":["node"]}' scripts/test-financial-insights-p3.ts
```

## 6. Acceptance criteria

- P3 is runtime-only. Git diff contains no `supabase/`, migration, DB service, persistence, notification, or AI/Gemini change.
- Only the eight approved insight types can be emitted.
- All candidate facts derive from P1/P2 outputs. P3 recomputes no financial metric.
- `safe_to_spend_shortfall` and `recorded_cash_flow_deficit` remain independently detectable and displayable.
- Home receives deterministic `homeInsights` capped at three; no Insight Center exists.
- A surplus is factual, current-state-only text without advice.
- Repeated invocation with identical facts returns the same candidate IDs/order/text, with no storage or historical input.
- TypeScript, lint, P1, P2, and P3 self-checks pass.
