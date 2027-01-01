/** Run: npx ts-node --compiler-options '{"module":"commonjs","skipLibCheck":true,"types":["node"]}' scripts/test-financial-insights-p3.ts */
const assert = {
  strictEqual(actual: unknown, expected: unknown, message = '') {
    if (actual !== expected) throw new Error(`Assertion failed: ${actual} !== ${expected}. ${message}`);
  },
  deepStrictEqual(actual: unknown, expected: unknown, message = '') {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`Assertion failed: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}. ${message}`);
    }
  },
  ok(value: unknown, message = '') {
    if (!value) throw new Error(`Assertion failed: truthy expected. ${message}`);
  },
};

import { GoalWithProjection } from '../src/models/financialGoals';
import { FinancialInsightFacts } from '../src/models/financialInsights';
import { buildFinancialInsightFacts } from '../src/services/financialInsightFacts';
import {
  computeFinancialInsights,
  detectFinancialInsights,
  prioritizeFinancialInsights,
} from '../src/services/financialInsightEngine';

const freeze = <T>(value: T): T => Object.freeze(value);
const goal = (overrides: Partial<GoalWithProjection> = {}): GoalWithProjection => freeze({
  id: 'goal-a', user_id: 'user-a', name: 'Dana Darurat', goal_type: 'emergency_fund',
  target_amount: 10_000_000, initial_progress: 0, target_date: '2027-02-01',
  monthly_allocation: 1_000_000, status: 'in_progress', current_progress: 1_000_000,
  remaining_target: 9_000_000, progress_percentage: 10, projected_months: 9,
  projected_completion_date: '2027-08-01', months_until_deadline: 1, deadline_status: 'ON_TRACK',
  attributed_transaction_count: 0, is_target_met: false, ...overrides,
});

const facts = (overrides: Partial<FinancialInsightFacts> = {}): FinancialInsightFacts => freeze({
  periodKey: '2026-11',
  safeToSpend: freeze({ status: 'ready', shortfall: 0, missingProfileFields: freeze([]) }),
  financialPosition: freeze({ status: 'recorded_cash_flow_balanced', netCashFlow: 0, observedInflow: 1_000_000, observedOutflow: 1_000_000 }),
  unclassifiedCount: 0,
  metrics: freeze({
    emergencyFundCoverage: 5,
    savingsCapacity: 500_000,
    availableLiquidity: 2_000_000,
    discretionarySpending: 300_000,
    observedMonthlySpending: 2_300_000,
  }),
  budget: freeze({ totalBudget: 3_000_000, totalUsed: 1_200_000 }),
  goals: freeze([]),
  ...overrides,
});
// Read through suppression: `financial_state_recap` is always a raw candidate and
// is dropped whenever a real insight survives, so detection alone would show it
// beside every insight. These assertions are about what the user finally sees.
const types = (input: FinancialInsightFacts) =>
  computeFinancialInsights(input).candidates.map(({ type }) => type);

console.log('Running P3 financial insights self-checks...');

const adapted = buildFinancialInsightFacts({
  periodKey: '2026-11',
  safeToSpend: { ...facts().safeToSpend, readiness: 'ready', amount: 1, rawAmount: 1, breakdown: null, unclassifiedCount: 0, reasonText: 'x' },
  financialPosition: { ...facts().financialPosition, label: 'x', factualStatement: 'x', unclassifiedSpendingCount: 0 },
  unclassifiedCount: -2,
  metrics: {
    netCashFlow: -300_000, savingsCapacity: 500_000, savingsRate: 10,
    expenseToIncomeRatio: 40, debtToIncomeRatio: 5, emergencyFundCoverage: 5,
    budgetUtilization: 40, discretionarySpending: 300_000, availableLiquidity: 2_000_000,
    unallocatedCash: 0, observedMonthlySpending: 2_300_000,
    netWorth: 2_500_000, observedMonthlyInflow: 2_000_000,
  },
  budget: facts().budget,
  goals: [goal()],
});
assert.strictEqual(adapted.unclassifiedCount, 0);
assert.strictEqual(adapted.financialPosition.netCashFlow, 0);
assert.strictEqual('label' in adapted.financialPosition, false, 'adapter must not leak irrelevant fields');

assert.deepStrictEqual(types(facts({ safeToSpend: freeze({ status: 'incomplete_profile', shortfall: 9, missingProfileFields: freeze([]) }) })), ['financial_profile_incomplete']);
assert.deepStrictEqual(types(facts({ unclassifiedCount: 2 })), ['transaction_classification_required']);
assert.deepStrictEqual(types(facts({ safeToSpend: freeze({ status: 'ready', shortfall: 250_000, missingProfileFields: freeze([]) }) })), ['safe_to_spend_shortfall']);
assert.deepStrictEqual(types(facts({ financialPosition: freeze({ status: 'recorded_cash_flow_deficit', netCashFlow: -300_000, observedInflow: 1, observedOutflow: 2 }) })), ['recorded_cash_flow_deficit']);
// These default facts are healthy (no shortfall, budget at 40%, emergency fund 5mo),
// so a healthy recap now absorbs the surplus insight instead of duplicating it.
assert.deepStrictEqual(types(facts({ financialPosition: freeze({ status: 'recorded_cash_flow_surplus', netCashFlow: 300_000, observedInflow: 2, observedOutflow: 1 }) })), ['financial_state_recap']);
assert.deepStrictEqual(types(facts({ goals: freeze([goal({ deadline_status: 'DELAYED', projected_months: 9 })]) })), ['goal_delayed']);
assert.deepStrictEqual(types(facts({ goals: freeze([goal({ projected_months: null, deadline_status: 'DELAYED' })]) })), ['goal_unprojectable']);
assert.deepStrictEqual(types(facts({ goals: freeze([goal({ is_target_met: true, current_progress: 10_000_000, projected_months: 0 })]) })), ['goal_target_reached']);

const incompleteAndUnknown = computeFinancialInsights(facts({
  safeToSpend: freeze({ status: 'incomplete_profile', shortfall: 250_000, missingProfileFields: freeze([]) }),
  unclassifiedCount: 2,
}));
assert.deepStrictEqual(incompleteAndUnknown.candidates.map(({ type }) => type), ['financial_profile_incomplete', 'transaction_classification_required']);
const partial = computeFinancialInsights(facts({
  unclassifiedCount: 1,
  financialPosition: freeze({ status: 'partial', netCashFlow: -300_000, observedInflow: 1, observedOutflow: 2 }),
}));
assert.deepStrictEqual(partial.candidates.map(({ type }) => type), ['transaction_classification_required']);
assert.deepStrictEqual(types(facts({ goals: freeze([goal({ is_target_met: true, deadline_status: 'DELAYED', projected_months: null })]) })), ['goal_target_reached']);
// A paused goal yields no real insight, so the recap now fills the card instead
// of the user getting nothing at all.
assert.deepStrictEqual(types(facts({ goals: freeze([goal({ status: 'paused', deadline_status: 'DELAYED', projected_months: null })]) })), ['financial_state_recap']);

const coexist = computeFinancialInsights(facts({
  safeToSpend: freeze({ status: 'ready', shortfall: 200_000, missingProfileFields: freeze([]) }),
  financialPosition: freeze({ status: 'recorded_cash_flow_deficit', netCashFlow: -300_000, observedInflow: 1, observedOutflow: 2 }),
}));
assert.deepStrictEqual(coexist.candidates.map(({ type, metric }) => [type, metric.amount]), [
  ['safe_to_spend_shortfall', 200_000], ['recorded_cash_flow_deficit', 300_000],
]);
// Read the surplus insight where it still exists: a non-healthy context.
const surplus = computeFinancialInsights(facts({
  financialPosition: freeze({ status: 'recorded_cash_flow_surplus', netCashFlow: 300_000, observedInflow: 2, observedOutflow: 1 }),
  safeToSpend: freeze({ status: 'incomplete_profile', shortfall: 0, missingProfileFields: freeze([]) }),
})).candidates.find(({ type }) => type === 'recorded_cash_flow_surplus')!;
assert.ok(!/alokasi|investasi|belanja|tabung/i.test(surplus.body), 'surplus must remain factual');

const priorityFacts = facts({
  safeToSpend: freeze({ status: 'ready', shortfall: 200_000, missingProfileFields: freeze([]) }),
  financialPosition: freeze({ status: 'recorded_cash_flow_deficit', netCashFlow: -300_000, observedInflow: 1, observedOutflow: 2 }),
  unclassifiedCount: 3,
  goals: freeze([
    goal({ id: 'goal-z', name: 'Z', target_date: '2027-03-01', deadline_status: 'DELAYED' }),
    goal({ id: 'goal-a', name: 'A', target_date: '2027-01-01', deadline_status: 'DELAYED' }),
    goal({ id: 'goal-c', name: 'C', target_date: null, deadline_status: 'DELAYED' }),
  ]),
});
const ordered = prioritizeFinancialInsights(detectFinancialInsights(priorityFacts), 10);
assert.deepStrictEqual(ordered.map(({ id }) => id), [
  'transaction_classification_required:current_period',
  'safe_to_spend_shortfall:current_period',
  'recorded_cash_flow_deficit:current_period',
  'goal_delayed:goal-a', 'goal_delayed:goal-z', 'goal_delayed:goal-c',
  // Priority ordering is asserted through the raw detection list on purpose:
  // recap is dropped by suppression whenever these real insights survive.
  'financial_state_recap:neutral',
]);
assert.deepStrictEqual(
  prioritizeFinancialInsights([...detectFinancialInsights(priorityFacts)].reverse(), 10).map(({ id }) => id),
  ordered.map(({ id }) => id),
  'prioritization must not depend on input order'
);
assert.strictEqual(prioritizeFinancialInsights(ordered, 3).length, 3);
assert.deepStrictEqual(prioritizeFinancialInsights(ordered, 0), []);
assert.deepStrictEqual(prioritizeFinancialInsights(ordered, -1), []);
assert.ok(new Set(computeFinancialInsights(priorityFacts).candidates.map(({ id }) => id)).size === computeFinancialInsights(priorityFacts).candidates.length);
assert.ok(!types(facts()).some((type) => ![
  'financial_profile_incomplete', 'transaction_classification_required', 'safe_to_spend_shortfall', 'recorded_cash_flow_deficit',
  'goal_delayed', 'goal_unprojectable', 'goal_target_reached', 'recorded_cash_flow_surplus',
  'financial_state_recap', 'emergency_fund_thin', 'budget_pressure',
].includes(type)));
// With no real signal left, the card shows a recap instead of nothing.
assert.deepStrictEqual(computeFinancialInsights(facts()).homeInsights.map(({ type }) => type), ['financial_state_recap'], 'empty facts fall back to a recap');

console.log('P3 financial insights self-checks passed.');
