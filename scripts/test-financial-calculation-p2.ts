/**
 * P2 Financial Intelligence Calculation Engine Self-Check (Pure Assertions)
 * Run: npx ts-node --compiler-options '{"module":"commonjs","skipLibCheck":true,"types":["node"]}' scripts/test-financial-calculation-p2.ts
 */

const assert = {
  strictEqual(actual: any, expected: any, msg?: string) {
    if (actual !== expected) {
      throw new Error(`Assertion failed: ${actual} !== ${expected}. ${msg || ''}`);
    }
  },
  deepStrictEqual(actual: any, expected: any, msg?: string) {
    const actStr = JSON.stringify(actual);
    const expStr = JSON.stringify(expected);
    if (actStr !== expStr) {
      throw new Error(`Assertion failed: ${actStr} !== ${expStr}. ${msg || ''}`);
    }
  },
  ok(val: any, msg?: string) {
    if (!val) {
      throw new Error(`Assertion failed: truthy expected, got ${val}. ${msg || ''}`);
    }
  },
};

import {
  calcGoalProgress,
  calcGoalProjection,
  calcGoalsSummary,
  calcGoalTradeOff,
  computeSafeToSpend,
} from '../src/services/financialCalculationEngine';
import { FinancialGoal } from '../src/models/financialGoals';
import { FinancialProfile, MonthlyRoleBreakdown } from '../src/models/financialIntelligence';
import { Tx } from '../src/models/types';

console.log('Running P2 Financial Intelligence calculation engine self-checks...\n');

// =========================================================================
// 1. Dual-Layer Attribution Semantics (calcGoalProgress)
// =========================================================================
console.log('Test 1: Dual-Layer Attribution Semantics...');
const mockGoal1: FinancialGoal = {
  id: 'goal-uuid-1',
  user_id: 'user-uuid-1',
  name: 'Dana Darurat 3 Bulan',
  goal_type: 'emergency_fund',
  target_amount: 15_000_000,
  initial_progress: 2_000_000,
  target_date: '2027-12-31',
  monthly_allocation: 1_000_000,
  status: 'in_progress',
};

const txList1: Tx[] = [
  // 1. Valid goal contribution attributed to goal-uuid-1
  {
    id: 101,
    name: 'Setor Bibit Reksadana',
    amount: 1_000_000,
    income: false,
    cat: 'Tabungan',
    date: '2026-11-02',
    goal_id: 'goal-uuid-1',
    financial_role_override: 'goal_contribution',
  },
  // 2. Goal contribution attributed to ANOTHER goal (must not leak)
  {
    id: 102,
    name: 'Tabungan Laptop',
    amount: 500_000,
    income: false,
    cat: 'Tabungan',
    date: '2026-11-03',
    goal_id: 'goal-uuid-2',
    financial_role_override: 'goal_contribution',
  },
  // 3. Essential expense attributed to goal-uuid-1 (non-goal_contribution must be ignored)
  {
    id: 103,
    name: 'Makan Bareng Teman',
    amount: 250_000,
    income: false,
    cat: 'Makan',
    date: '2026-11-04',
    goal_id: 'goal-uuid-1',
    financial_role_override: 'essential',
  },
  // 4. Income with goal_id (income must NEVER count toward goal progress)
  {
    id: 104,
    name: 'Gaji Bulanan',
    amount: 5_000_000,
    income: true,
    cat: 'Gaji',
    date: '2026-11-01',
    goal_id: 'goal-uuid-1',
    financial_role_override: 'income',
  },
  // 5. Unattributed goal_contribution (goal_id is null) - ignored by goal-uuid-1
  {
    id: 105,
    name: 'Nabung Bebas',
    amount: 300_000,
    income: false,
    cat: 'Tabungan',
    date: '2026-11-05',
    financial_role_override: 'goal_contribution',
  },
];

const derivedProgress1 = calcGoalProgress(mockGoal1, txList1);
// Expected: initial_progress (2,000,000) + tx 101 (1,000,000) = 3,000,000
assert.strictEqual(
  derivedProgress1,
  3_000_000,
  'calcGoalProgress must only sum outgoing goal_contributions matching goal_id'
);
console.log('✓ Dual-layer attribution strictly verified (no leakage, no non-goal pollution).\n');

// =========================================================================
// 2. Projection Ceiling Division & Edge Cases (calcGoalProjection)
// =========================================================================
console.log('Test 2: Projection Ceiling Division & Edge Cases...');
const refDate = new Date('2026-11-01T00:00:00Z');

// Case A: Normal ceiling division
// Target: 15,000,000 | Progress: 3,000,000 | Remaining: 12,000,000 | Monthly: 1,000,000 -> 12 months
const projA = calcGoalProjection(mockGoal1, 3_000_000, refDate);
assert.strictEqual(projA.remainingTarget, 12_000_000);
assert.strictEqual(projA.projectedMonths, 12);
assert.strictEqual(projA.isTargetMet, false);
assert.strictEqual(projA.deadlineStatus, 'ON_TRACK');

// Case B: Non-divisible remainder requires Math.ceil
// Target: 10,000,000 | Progress: 1,000,000 | Remaining: 9,000,000 | Monthly: 2,000,000 -> ceil(9/2) = 5 months
const mockGoalB: FinancialGoal = {
  ...mockGoal1,
  target_amount: 10_000_000,
  monthly_allocation: 2_000_000,
};
const projB = calcGoalProjection(mockGoalB, 1_000_000, refDate);
assert.strictEqual(projB.projectedMonths, 5, 'Must use ceil division for non-integer months');

// Case C: Monthly allocation is 0
const mockGoalZeroAlloc: FinancialGoal = {
  ...mockGoal1,
  monthly_allocation: 0,
};
const projZero = calcGoalProjection(mockGoalZeroAlloc, 1_000_000, refDate);
assert.strictEqual(projZero.projectedMonths, null);
assert.strictEqual(projZero.projectedCompletionDate, null);
assert.strictEqual(projZero.deadlineStatus, 'DELAYED'); // Has target_date but allocation 0

// Case D: Target already met (progress >= target)
const projMet = calcGoalProjection(mockGoal1, 15_500_000, refDate);
assert.strictEqual(projMet.remainingTarget, 0);
assert.strictEqual(projMet.projectedMonths, 0);
assert.strictEqual(projMet.isTargetMet, true);
assert.strictEqual(projMet.progressPercentage, 100);
assert.strictEqual(projMet.deadlineStatus, 'ON_TRACK');
console.log('✓ Projection division and edge cases verified.\n');

// =========================================================================
// 3. Deadline Status Derivation (ON_TRACK, DELAYED, NO_DEADLINE)
// =========================================================================
console.log('Test 3: Deadline Status Derivation...');
// Reference: 2026-11-01
// Target: 2027-01-01 (2 months away)
// Case A: Remaining 1,000,000, Monthly 1,000,000 -> 1 month -> Projected 2026-12-01 <= 2027-01-01 -> ON_TRACK
const goalOnTrack: FinancialGoal = {
  ...mockGoal1,
  target_amount: 2_000_000,
  monthly_allocation: 1_000_000,
  target_date: '2027-01-01',
};
const resOnTrack = calcGoalProjection(goalOnTrack, 1_000_000, refDate);
assert.strictEqual(resOnTrack.deadlineStatus, 'ON_TRACK');

// Case B: Remaining 5,000,000, Monthly 1,000,000 -> 5 months -> Projected 2027-04-01 > 2027-01-01 -> DELAYED
const goalDelayed: FinancialGoal = {
  ...mockGoal1,
  target_amount: 6_000_000,
  monthly_allocation: 1_000_000,
  target_date: '2027-01-01',
};
const resDelayed = calcGoalProjection(goalDelayed, 1_000_000, refDate);
assert.strictEqual(resDelayed.deadlineStatus, 'DELAYED');

// Case C: Target date is null -> NO_DEADLINE
const goalNoDeadline: FinancialGoal = {
  ...mockGoal1,
  target_date: null,
};
const resNoDeadline = calcGoalProjection(goalNoDeadline, 1_000_000, refDate);
assert.strictEqual(resNoDeadline.deadlineStatus, 'NO_DEADLINE');
console.log('✓ Deadline status logic verified.\n');

// =========================================================================
// 4. Multi-Goal Summary & Lifecycle State Invariants (calcGoalsSummary)
// =========================================================================
console.log('Test 4: Multi-Goal Summary & Lifecycle Invariants...');
const mockGoalsList: FinancialGoal[] = [
  {
    id: 'g-1',
    user_id: 'user-1',
    name: 'Goal In Progress 1',
    goal_type: 'emergency_fund',
    target_amount: 10_000_000,
    initial_progress: 0,
    target_date: null,
    monthly_allocation: 1_000_000,
    status: 'in_progress',
  },
  {
    id: 'g-2',
    user_id: 'user-1',
    name: 'Goal In Progress 2',
    goal_type: 'gadget',
    target_amount: 15_000_000,
    initial_progress: 0,
    target_date: null,
    monthly_allocation: 1_500_000,
    status: 'in_progress',
  },
  {
    id: 'g-3',
    user_id: 'user-1',
    name: 'Goal Paused',
    goal_type: 'travel',
    target_amount: 5_000_000,
    initial_progress: 0,
    target_date: null,
    monthly_allocation: 500_000,
    status: 'paused', // MUST NOT contribute to monthly allocation
  },
  {
    id: 'g-4',
    user_id: 'user-1',
    name: 'Goal Completed',
    goal_type: 'education',
    target_amount: 3_000_000,
    initial_progress: 3_000_000,
    target_date: null,
    monthly_allocation: 1_000_000,
    status: 'completed', // MUST NOT contribute to monthly allocation
  },
  {
    id: 'g-5',
    user_id: 'user-1',
    name: 'Goal Abandoned',
    goal_type: 'custom',
    target_amount: 2_000_000,
    initial_progress: 0,
    target_date: null,
    monthly_allocation: 750_000,
    status: 'abandoned', // MUST NOT contribute to monthly allocation
  },
];

const legacyProfile: FinancialProfile = {
  user_id: 'user-1',
  employment_status: 'karyawan',
  monthly_income: 10_000_000,
  income_stability: 'tetap',
  monthly_essential_expenses: 4_000_000,
  monthly_debt_payments: 1_000_000,
  emergency_fund: 10_000_000,
  dependents: 0,
  monthly_safety_allocation: 1_000_000,
  goal_state: 'active',
  primary_goal: 'Dana Darurat',
  goal_target_amount: 15_000_000,
  goal_target_date: '2027-01-01',
  goal_monthly_allocation: 2_000_000, // Legacy profile has 2M
  risk_tolerance: 'moderat',
  investment_experience: 'pemula',
  profile_step_completed: 3,
};

// When goals table has records:
const summaryGoalsTable = calcGoalsSummary(mockGoalsList, legacyProfile);
// In-progress: g-1 (1,000,000) + g-2 (1,500,000) = 2,500,000
assert.strictEqual(summaryGoalsTable.totalMonthlyAllocation, 2_500_000);
assert.strictEqual(summaryGoalsTable.activeGoalsCount, 2);
assert.strictEqual(summaryGoalsTable.completedGoalsCount, 1);
assert.strictEqual(summaryGoalsTable.pausedGoalsCount, 1);

// When user has ZERO goals in table -> Fallback to legacyProfile
const summaryLegacy = calcGoalsSummary([], legacyProfile);
assert.strictEqual(summaryLegacy.totalMonthlyAllocation, 2_000_000);
assert.strictEqual(summaryLegacy.activeGoalsCount, 0);

console.log('✓ Multi-goal lifecycle status and backward compatibility precedence verified.\n');

// =========================================================================
// 5. Safe-to-Spend Multi-Goal Integration (computeSafeToSpend)
// =========================================================================
console.log('Test 5: Safe-to-Spend Multi-Goal Precedence & Zero Double-Counting...');
const mtdRoles: MonthlyRoleBreakdown = {
  periodKey: '2026-11',
  incomeObserved: 0,
  essentialPaid: 0,
  flexiblePaid: 0,
  debtPaid: 0,
  safetyPaid: 0,
  goalPaid: 0,
  transferPaid: 0,
  unknownSpending: 0,
  unknownSpendingCount: 0,
  unknownInflow: 0,
  unknownInflowCount: 0,
  directionConflictCount: 0,
};

// Income: 10,000,000
// E: 4,000,000 | D: 1,000,000 | S: 1,000,000
// Profile legacy G: 2,000,000 -> Pool = 10M - (4M+1M+1M+2M) = 2,000,000
const stsLegacy = computeSafeToSpend(legacyProfile, mtdRoles);
assert.ok(stsLegacy.breakdown !== null);
assert.strictEqual(stsLegacy.breakdown?.goalPlanned, 2_000_000);
assert.strictEqual(stsLegacy.breakdown?.goalPlannedSource, 'legacy_profile');
assert.strictEqual(stsLegacy.amount, 2_000_000);

// With P2 active goals: G_total = 2,500,000 (from g-1 and g-2)
// Pool = 10M - (4M+1M+1M+2.5M) = 1,500,000
// ZERO double counting: does NOT add legacy 2M + goals 2.5M
const stsGoals = computeSafeToSpend(legacyProfile, mtdRoles, mockGoalsList);
assert.ok(stsGoals.breakdown !== null);
assert.strictEqual(stsGoals.breakdown?.goalPlanned, 2_500_000);
assert.strictEqual(stsGoals.breakdown?.goalPlannedSource, 'goals_table');
assert.strictEqual(stsGoals.breakdown?.activeGoalsCount, 2);
assert.strictEqual(stsGoals.amount, 1_500_000);
console.log('✓ Safe-to-Spend precedence and zero double-counting verified.\n');

// =========================================================================
// 6. Constraint Collision Detection (Income < E + D + S + G_total)
// =========================================================================
console.log('Test 6: Constraint Collision Detection...');
// Income = 7,000,000
// Commitments: E (4,000,000) + D (1,000,000) + S (1,000,000) = 6,000,000
// Active Goals: 2,500,000
// Total Committed: 8,500,000 > 7,000,000 -> Shortfall = 1,500,000
const tightProfile: FinancialProfile = {
  ...legacyProfile,
  monthly_income: 7_000_000,
};
const stsCollision = computeSafeToSpend(tightProfile, mtdRoles, mockGoalsList);
assert.strictEqual(
  stsCollision.hasConstraintCollision,
  true,
  'Must flag constraint collision when Income < Commitments'
);
assert.strictEqual(
  stsCollision.collisionShortfall,
  1_500_000,
  'Shortfall must equal exactly Commitments - Income'
);
assert.strictEqual(stsCollision.amount, 0, 'Amount must floor to 0');
assert.strictEqual(stsCollision.shortfall, 1_500_000);
assert.strictEqual(stsCollision.rawAmount, -1_500_000);

// Non-colliding scenario
const normalProfile: FinancialProfile = {
  ...legacyProfile,
  monthly_income: 12_000_000,
};
const stsNoCollision = computeSafeToSpend(normalProfile, mtdRoles, mockGoalsList);
assert.strictEqual(stsNoCollision.hasConstraintCollision, false);
assert.strictEqual(stsNoCollision.collisionShortfall, 0);
assert.ok((stsNoCollision.amount ?? 0) > 0);
console.log('✓ Constraint collision detection verified.\n');

// =========================================================================
// 7. Goal Trade-Off Simulation (calcGoalTradeOff)
// =========================================================================
console.log('Test 7: Goal Trade-Off Simulation...');
// Starting state: g-1 is 1M, g-2 is 1.5M. Total G = 2.5M.
// In normalProfile (Income 12M, E: 4M, D: 1M, S: 1M -> Fixed = 6M):
// Current pool = 12M - (6M + 2.5M) = 3.5M -> Daily = Math.floor(3.5M / 30) = 116,666
// Trade-off: Increase g-1 allocation from 1,000,000 to 2,000,000 (+1,000,000)
// New G_total = 3.5M.
// New pool = 12M - (6M + 3.5M) = 2.5M -> Daily = Math.floor(2.5M / 30) = 83,333
const tradeOff = calcGoalTradeOff(
  mockGoalsList,
  normalProfile,
  mtdRoles,
  'g-1',
  2_000_000,
  refDate
);

assert.ok(tradeOff !== null);
assert.strictEqual(tradeOff?.goalId, 'g-1');
assert.strictEqual(tradeOff?.originalAllocation, 1_000_000);
assert.strictEqual(tradeOff?.newAllocation, 2_000_000);

// Pool drops by 1,000,000, daily drops
assert.ok((tradeOff?.deltaSafeToSpend ?? 0) < 0, 'Safe to spend daily must decrease when goal allocation increases');

// g-1 Target: 10,000,000. Progress: 0. Remaining: 10,000,000.
// Current months: ceil(10M / 1M) = 10 months.
// New months: ceil(10M / 2M) = 5 months.
assert.strictEqual(tradeOff?.originalProjectedMonths, 10);
assert.strictEqual(tradeOff?.newProjectedMonths, 5);
assert.strictEqual(tradeOff?.hasCollision, false);
console.log('✓ Goal trade-off calculation verified.\n');

console.log('====================================================');
console.log('🎉 ALL 7 P2 FINANCIAL INTELLIGENCE INVARIANTS PASSED!');
console.log('====================================================');
