function assertStrictEqual<T>(actual: T, expected: T, message?: string) {
  if (actual !== expected) {
    throw new Error(
      `Assertion failed: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}. ${message || ''}`
    );
  }
}

function assertTrue(condition: boolean, message?: string) {
  if (!condition) {
    throw new Error(`Assertion failed: expected true. ${message || ''}`);
  }
}

import { parseIsoOrDisplayDate, getPeriodKeyFromDate } from '../src/utils/date';
import { withTransactionRole, resolveRoleMutationOutcome } from '../src/controllers/useTransactions';
import { Tx, FinancialRole } from '../src/models/types';
import { FinancialGoal } from '../src/models/financialGoals';

console.log('====================================================');
console.log('FINORA V1 STABILIZATION: REMEDIATION WAVE 1 SUITE');
console.log('====================================================\n');

// ============================================================================
// PART 1: V1-HIGH-003 DATE PARSER MONTH SUBSTRING COLLISION REGRESSION TESTS
// ============================================================================
console.log('--- 1. Testing V1-HIGH-003: Date Parser Invariants ---');

// Case 1: Superindo Mart 15 Jan 2026 -> must be Jan (0)
const res1 = parseIsoOrDisplayDate('Superindo Mart 15 Jan 2026');
assertStrictEqual(res1.monthIndex, 0, 'Superindo Mart 15 Jan 2026 must be January');
assertStrictEqual(res1.day, 15, 'Day must be 15');
assertStrictEqual(res1.year, 2026, 'Year must be 2026');
assertStrictEqual(getPeriodKeyFromDate('Superindo Mart 15 Jan 2026'), '2026-01');

// Case 2: Indomaret 15 Jan 2026 -> must be Jan (0)
const res2 = parseIsoOrDisplayDate('Indomaret 15 Jan 2026');
assertStrictEqual(res2.monthIndex, 0, 'Indomaret 15 Jan 2026 must be January');
assertStrictEqual(res2.day, 15);
assertStrictEqual(res2.year, 2026);
assertStrictEqual(getPeriodKeyFromDate('Indomaret 15 Jan 2026'), '2026-01');

// Case 3: 15 Mar 2026 -> must be Mar (2)
const res3 = parseIsoOrDisplayDate('15 Mar 2026');
assertStrictEqual(res3.monthIndex, 2, '15 Mar 2026 must be March');
assertStrictEqual(res3.day, 15);
assertStrictEqual(res3.year, 2026);
assertStrictEqual(getPeriodKeyFromDate('15 Mar 2026'), '2026-03');

// Case 4: 15 Maret 2026 -> must be Mar (2)
const res4 = parseIsoOrDisplayDate('15 Maret 2026');
assertStrictEqual(res4.monthIndex, 2, '15 Maret 2026 must be March');
assertStrictEqual(res4.day, 15);
assertStrictEqual(res4.year, 2026);
assertStrictEqual(getPeriodKeyFromDate('15 Maret 2026'), '2026-03');

// Case 5: 15 Jan 2026 -> must be Jan (0)
const res5 = parseIsoOrDisplayDate('15 Jan 2026');
assertStrictEqual(res5.monthIndex, 0, '15 Jan 2026 must be January');
assertStrictEqual(res5.day, 15);
assertStrictEqual(res5.year, 2026);
assertStrictEqual(getPeriodKeyFromDate('15 Jan 2026'), '2026-01');

// Case 6: Existing ISO date -> 2026-11-08
const res6 = parseIsoOrDisplayDate('2026-11-08');
assertStrictEqual(res6.monthIndex, 10, '2026-11-08 must be November');
assertStrictEqual(res6.day, 8);
assertStrictEqual(res6.year, 2026);
assertStrictEqual(getPeriodKeyFromDate('2026-11-08'), '2026-11');

// Case 7: Existing display-date format -> 8 Nov 2026
const res7 = parseIsoOrDisplayDate('8 Nov 2026');
assertStrictEqual(res7.monthIndex, 10, '8 Nov 2026 must be November');
assertStrictEqual(res7.day, 8);
assertStrictEqual(res7.year, 2026);
assertStrictEqual(getPeriodKeyFromDate('8 Nov 2026'), '2026-11');

// Case 8: Adversarial merchant strings
const resAdv1 = parseIsoOrDisplayDate('Kopitiam Mei Ling 05 Okt 2026');
assertStrictEqual(resAdv1.monthIndex, 9, 'Kopitiam Mei Ling 05 Okt 2026 must be October, not May');
assertStrictEqual(resAdv1.day, 5);

const resAdv2 = parseIsoOrDisplayDate('Alfamart 10 Des 2026');
assertStrictEqual(resAdv2.monthIndex, 11, 'Alfamart 10 Des 2026 must be December');
assertStrictEqual(resAdv2.day, 10);

const resAdv3 = parseIsoOrDisplayDate('Grand Lucky Market 20 Feb 2026');
assertStrictEqual(resAdv3.monthIndex, 1, 'Grand Lucky Market 20 Feb 2026 must be February');
assertStrictEqual(resAdv3.day, 20);

const resAdv4 = parseIsoOrDisplayDate('Indomaret Point 02 Agu 2026');
assertStrictEqual(resAdv4.monthIndex, 7, 'Indomaret Point 02 Agu 2026 must be August');
assertStrictEqual(resAdv4.day, 2);

console.log('✓ V1-HIGH-003 all date parser test cases PASSED.\n');

// ============================================================================
// PART 2: V1-HIGH-001 TRANSACTION GOAL CLASSIFICATION REGRESSION TESTS
// ============================================================================
console.log('--- 2. Testing V1-HIGH-001: Transaction Goal Classification Path ---');

const baseTx: Tx = {
  id: 'tx-100',
  name: 'Setoran Rutin',
  date: '8 Nov 2026',
  cat: 'Transfer',
  amount: 1000000,
  income: false,
  financial_role_override: null,
  goal_id: null,
};

const dummyGoal: FinancialGoal = {
  id: 'goal-uuid-1234',
  user_id: 'user-uuid-abcd',
  name: 'Dana Darurat',
  goal_type: 'emergency_fund',
  target_amount: 10000000,
  initial_progress: 2000000,
  target_date: '2027-12-31',
  monthly_allocation: 1000000,
  status: 'in_progress',
  notes: null,
  created_at: '2026-11-01',
  updated_at: '2026-11-01',
};

// 2.A: goal_contribution + valid goal -> goalId must be attributed
const goalTx = withTransactionRole(baseTx, 'goal_contribution', dummyGoal.id);
assertStrictEqual(goalTx.financial_role_override, 'goal_contribution');
assertStrictEqual(goalTx.resolved_financial_role, 'goal_contribution');
assertStrictEqual(goalTx.goal_id, 'goal-uuid-1234', 'Transaction must carry goal_id');

// Simulate outcome resolution on mutation success
const outcomeSuccess = resolveRoleMutationOutcome(
  baseTx,
  'goal_contribution',
  true,
  true,
  dummyGoal.id
);
assertStrictEqual(outcomeSuccess.confirmed.goal_id, 'goal-uuid-1234');
assertStrictEqual(outcomeSuccess.confirmed.financial_role_override, 'goal_contribution');

// 2.B: non-goal role -> goalId must not be set or must be cleared/null
const essentialTx = withTransactionRole(goalTx, 'essential', null);
assertStrictEqual(essentialTx.financial_role_override, 'essential');
assertStrictEqual(essentialTx.goal_id, null, 'Non-goal role must have null goal_id');

const flexibleTx = withTransactionRole(baseTx, 'flexible');
assertStrictEqual(flexibleTx.financial_role_override, 'flexible');
assertStrictEqual(flexibleTx.goal_id, null);

// 2.C: cancel / failure -> rollback must restore confirmed state without corrupting goal_id
const outcomeFailure = resolveRoleMutationOutcome(
  baseTx,
  'goal_contribution',
  false,
  true,
  dummyGoal.id
);
assertStrictEqual(outcomeFailure.confirmed.goal_id, null, 'Failed mutation must not confirm goal_id');
assertStrictEqual(outcomeFailure.rollback?.goal_id, null, 'Rollback must preserve original goal_id');

// 2.D: Existing role classification paths remain completely backwards-compatible
const rolesToTest: FinancialRole[] = [
  'essential',
  'debt',
  'flexible',
  'safety_contribution',
  'transfer',
  'income',
];
for (const role of rolesToTest) {
  const updated = withTransactionRole(baseTx, role);
  assertStrictEqual(updated.financial_role_override, role);
  assertStrictEqual(updated.resolved_financial_role, role);
}

console.log('✓ V1-HIGH-001 all transaction classification invariants PASSED.\n');

console.log('====================================================');
console.log('🎉 ALL WAVE 1 REMEDIATION REGRESSION TESTS PASSED!');
console.log('====================================================');
