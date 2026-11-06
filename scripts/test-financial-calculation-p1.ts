/**
 * P1 Financial Intelligence Calculation Engine Self-Check (Pure Assertions)
 * Run: npx ts-node scripts/test-financial-calculation-p1.ts
 */

const assert = {
  strictEqual(actual: any, expected: any, msg?: string) {
    if (actual !== expected) {
      throw new Error(`Assertion failed: ${actual} !== ${expected}. ${msg || ''}`);
    }
  },
  ok(val: any, msg?: string) {
    if (!val) {
      throw new Error(`Assertion failed: truthy expected, got ${val}. ${msg || ''}`);
    }
  },
};
import {
  resolveEffectiveRole,
  aggregateMonthToDateRoles,
  computeSafeToSpend,
  computeFinancialPosition,
} from '../src/services/financialCalculationEngine';
import { Tx } from '../src/models/types';
import { FinancialProfile, MonthlyRoleBreakdown } from '../src/models/financialIntelligence';

console.log('Running P1 calculation engine self-checks...');

// 1. Role Resolver Precedence & Conflict Tests
const txNormalExpense: Tx = {
  id: 1,
  name: 'Makan Siang',
  date: '2026-11-01',
  cat: 'Makan',
  amount: 25000,
  income: false,
};
const res1 = resolveEffectiveRole(txNormalExpense, 'essential');
assert.strictEqual(res1.role, 'essential');
assert.strictEqual(res1.isDirectionConflict, false);

// Override precedence over category role
const txOverridden: Tx = {
  ...txNormalExpense,
  financial_role_override: 'flexible',
};
const res2 = resolveEffectiveRole(txOverridden, 'essential');
assert.strictEqual(res2.role, 'flexible');
assert.strictEqual(res2.source, 'override');

// Direction conflict: outgoing income
const txOutgoingIncome: Tx = {
  ...txNormalExpense,
  financial_role_override: 'income',
  income: false,
};
const res3 = resolveEffectiveRole(txOutgoingIncome);
assert.strictEqual(res3.role, 'unknown');
assert.strictEqual(res3.isDirectionConflict, true);

// Direction conflict: incoming essential
const txIncomingEssential: Tx = {
  id: 2,
  name: 'Refund Makan',
  date: '2026-11-01',
  cat: 'Makan',
  amount: 15000,
  income: true,
  financial_role_override: 'essential',
};
const res4 = resolveEffectiveRole(txIncomingEssential);
assert.strictEqual(res4.role, 'unknown');
assert.strictEqual(res4.isDirectionConflict, true);

// Transfer: always excluded
const txTransfer: Tx = {
  id: 3,
  name: 'Transfer ke Tabungan',
  date: '2026-11-02',
  cat: 'Transfer',
  amount: 100000,
  income: false,
};
const res5 = resolveEffectiveRole(txTransfer);
assert.strictEqual(res5.role, 'transfer');
assert.strictEqual(res5.isDirectionConflict, false);

// 2. Monthly Role Aggregator Test
const sampleTransactions: Tx[] = [
  { id: '10', name: 'Gaji', date: '2026-11-01', cat: 'Pemasukan', amount: 8000000, income: true },
  { id: '11', name: 'Makan Warteg', date: '2026-11-02', cat: 'Makan', amount: 50000, income: false, category_financial_role: 'essential' },
  { id: '12', name: 'Kopi', date: '2026-11-03', cat: 'Belanja', amount: 30000, income: false, category_financial_role: 'flexible' },
  { id: '13', name: 'Cicilan Laptop', date: '2026-11-04', cat: 'Tagihan', amount: 500000, income: false, financial_role_override: 'debt' },
  { id: '14', name: 'Topup Bibit Darurat', date: '2026-11-05', cat: 'Transfer', amount: 300000, income: false, financial_role_override: 'safety_contribution' },
  { id: '15', name: 'Tabungan Nikah', date: '2026-11-06', cat: 'Transfer', amount: 200000, income: false, financial_role_override: 'goal_contribution' },
  { id: '16', name: 'Pindah Saldo', date: '2026-11-06', cat: 'Transfer', amount: 1000000, income: false },
  { id: '17', name: 'Beli Mystery Box', date: '2026-11-06', cat: 'Tagihan', amount: 75000, income: false }, // Tagihan default = unknown
];

const mtd = aggregateMonthToDateRoles(sampleTransactions, '2026-11');
assert.strictEqual(mtd.incomeObserved, 8000000);
assert.strictEqual(mtd.essentialPaid, 50000);
assert.strictEqual(mtd.flexiblePaid, 30000);
assert.strictEqual(mtd.debtPaid, 500000);
assert.strictEqual(mtd.safetyPaid, 300000);
assert.strictEqual(mtd.goalPaid, 200000);
assert.strictEqual(mtd.transferPaid, 1000000);
assert.strictEqual(mtd.unknownSpending, 75000);
assert.strictEqual(mtd.unknownSpendingCount, 1);

// 3. Safe-to-Spend Evaluator Tests
const baseProfile: FinancialProfile = {
  user_id: 'user-1',
  employment_status: 'karyawan',
  monthly_income: 8000000,
  income_stability: 'tetap',
  monthly_essential_expenses: 3000000,
  monthly_debt_payments: 500000,
  emergency_fund: 10000000,
  dependents: 0,
  monthly_safety_allocation: 500000,
  goal_state: 'active',
  primary_goal: 'Dana Darurat',
  goal_target_amount: 15000000,
  goal_target_date: '2027-01-01',
  goal_monthly_allocation: 500000,
  risk_tolerance: 'moderat',
  investment_experience: 'pemula',
  profile_step_completed: 3,
};

// Test classification_required because of 1 unknown transaction
const stsClassReq = computeSafeToSpend(baseProfile, mtd);
assert.strictEqual(stsClassReq.status, 'classification_required');
assert.strictEqual(stsClassReq.unclassifiedCount, 1);

// Resolve the unknown transaction and re-aggregate
const cleanTransactions = sampleTransactions.filter((t) => t.id !== '17');
const cleanMtd = aggregateMonthToDateRoles(cleanTransactions, '2026-11');
assert.strictEqual(cleanMtd.unknownSpendingCount, 0);

// Test ready state
// I = 8.000.000
// F_paid = 30.000
// max(E, E_paid) = max(3.000.000, 50.000) = 3.000.000
// max(D, D_paid) = max(500.000, 500.000) = 500.000
// max(S, S_paid) = max(500.000, 300.000) = 500.000
// max(G, G_paid) = max(500.000, 200.000) = 500.000
// Raw = 8.000.000 - 30.000 - 3.000.000 - 500.000 - 500.000 - 500.000 = 3.470.000
const stsReady = computeSafeToSpend(baseProfile, cleanMtd);
assert.strictEqual(stsReady.status, 'ready');
assert.strictEqual(stsReady.amount, 3470000);
assert.strictEqual(stsReady.shortfall, 0);
assert.strictEqual(stsReady.rawAmount, 3470000);

// Test shortfall (when flexible spending exceeds safe amount)
const highSpendMtd: MonthlyRoleBreakdown = {
  ...cleanMtd,
  flexiblePaid: 4000000, // exceeds 3.470.000
};
const stsShortfall = computeSafeToSpend(baseProfile, highSpendMtd);
assert.strictEqual(stsShortfall.status, 'ready');
assert.strictEqual(stsShortfall.amount, 0);
assert.strictEqual(stsShortfall.shortfall, 500000); // 3.470.000 - 4.000.000 = -500.000

// Test fluktuatif income stability -> methodology_pending
const fluktuatifProfile: FinancialProfile = {
  ...baseProfile,
  income_stability: 'fluktuatif',
};
const stsPending = computeSafeToSpend(fluktuatifProfile, cleanMtd);
assert.strictEqual(stsPending.status, 'methodology_pending');

// Test incomplete profile
const incompleteProfile: FinancialProfile = {
  ...baseProfile,
  monthly_debt_payments: null,
};
const stsIncomplete = computeSafeToSpend(incompleteProfile, cleanMtd);
assert.strictEqual(stsIncomplete.status, 'incomplete_profile');
assert.ok(stsIncomplete.missingProfileFields.includes('monthly_debt_payments'));

// 4. Financial Position Evaluator Tests
const posPartial = computeFinancialPosition(mtd);
assert.strictEqual(posPartial.status, 'partial');

const posSurplus = computeFinancialPosition(cleanMtd);
assert.strictEqual(posSurplus.status, 'recorded_cash_flow_surplus');
assert.strictEqual(posSurplus.netCashFlow, 8000000 - (50000 + 30000 + 500000 + 300000 + 200000));

const emptyMtd: MonthlyRoleBreakdown = {
  ...cleanMtd,
  incomeObserved: 0,
  essentialPaid: 0,
  flexiblePaid: 0,
  debtPaid: 0,
  safetyPaid: 0,
  goalPaid: 0,
};
const posIncomplete = computeFinancialPosition(emptyMtd, false);
assert.strictEqual(posIncomplete.status, 'incomplete');

// 5. Deterministic QA Step-by-Step Scenario
console.log('--- 5. Deterministic Step-by-Step QA Scenario ---');
const qaProfile: FinancialProfile = {
  user_id: 'qa-user-1',
  employment_status: 'karyawan',
  monthly_income: 5000000,
  income_stability: 'tetap',
  monthly_essential_expenses: 2000000,
  monthly_debt_payments: 500000,
  emergency_fund: 3000000, // Emergency stock - must NOT be subtracted
  dependents: 0,
  monthly_safety_allocation: 500000,
  goal_state: 'no_goal',
  primary_goal: null,
  goal_target_amount: null,
  goal_target_date: null,
  goal_monthly_allocation: null,
  risk_tolerance: 'moderat',
  investment_experience: 'pemula',
  profile_step_completed: 3,
};

// 5.1 Profile-only Safe-to-Spend
const emptyBreakdown = aggregateMonthToDateRoles([], '2026-11');
const stsStep1 = computeSafeToSpend(qaProfile, emptyBreakdown);
assert.strictEqual(stsStep1.status, 'ready', 'Step 1 status must be ready');
assert.strictEqual(stsStep1.amount, 2000000, 'Profile-only Safe-to-Spend must equal Rp2.000.000');
console.log('✓ Profile-only Safe-to-Spend = Rp2.000.000 (Emergency stock Rp3.000.000 NOT subtracted)');

// 5.2 Flexible spend Rp500.000
const txFlex: Tx = { id: 'tx-flex', name: 'Ngopi', date: '2026-11-02', cat: 'Belanja', amount: 500000, income: false, category_financial_role: 'flexible' };
const breakdownStep2 = aggregateMonthToDateRoles([txFlex], '2026-11');
const stsStep2 = computeSafeToSpend(qaProfile, breakdownStep2);
assert.strictEqual(stsStep2.status, 'ready');
assert.strictEqual(stsStep2.amount, 1500000, 'Safe-to-Spend after Rp500k flexible spend must equal Rp1.500.000');
console.log('✓ Flexible spend Rp500.000 -> Safe-to-Spend = Rp1.500.000');

// 5.3 Essential realization Rp500.000 -> Safe-to-Spend remains Rp1.500.000 (anti-double-counting)
const txEss: Tx = { id: 'tx-ess', name: 'Belanja Bahan Makanan', date: '2026-11-03', cat: 'Makan', amount: 500000, income: false, category_financial_role: 'essential' };
const breakdownStep3 = aggregateMonthToDateRoles([txFlex, txEss], '2026-11');
const stsStep3 = computeSafeToSpend(qaProfile, breakdownStep3);
assert.strictEqual(stsStep3.status, 'ready');
assert.strictEqual(stsStep3.amount, 1500000, 'Essential realization within envelope must NOT reduce Safe-to-Spend (anti-double-counting)');
console.log('✓ Essential realization Rp500.000 -> Safe-to-Spend remains Rp1.500.000 (anti-double-counting)');

// 5.4 Tagihan without override -> status 'classification_required', amount null, count 1
const txTagihanUnclassified: Tx = { id: 'tx-tagihan', name: 'Tagihan Listrik', date: '2026-11-04', cat: 'Tagihan', amount: 200000, income: false };
const breakdownStep4 = aggregateMonthToDateRoles([txFlex, txEss, txTagihanUnclassified], '2026-11');
const stsStep4 = computeSafeToSpend(qaProfile, breakdownStep4);
assert.strictEqual(stsStep4.status, 'classification_required', 'Tagihan without override must trigger classification_required');
assert.strictEqual(stsStep4.amount, null, 'Amount must be null during classification_required');
assert.strictEqual(stsStep4.unclassifiedCount, 1, 'Unclassified count must be 1');
console.log("✓ Tagihan without override -> status 'classification_required', amount null, count 1");

// 5.5 Resolve Tagihan to essential -> Safe-to-Spend returns to Rp1.500.000
const txTagihanResolved: Tx = { ...txTagihanUnclassified, financial_role_override: 'essential' };
const breakdownStep5 = aggregateMonthToDateRoles([txFlex, txEss, txTagihanResolved], '2026-11');
const stsStep5 = computeSafeToSpend(qaProfile, breakdownStep5);
assert.strictEqual(stsStep5.status, 'ready', 'Resolving Tagihan must restore status to ready');
assert.strictEqual(stsStep5.amount, 1500000, 'Safe-to-Spend must return to Rp1.500.000');
console.log('✓ Resolve Tagihan to essential -> Safe-to-Spend returns to Rp1.500.000');

// 5.6 Display - Shortfall === Raw in 1000 randomized property iterations
for (let i = 0; i < 1000; i++) {
  const randIncome = Math.floor(Math.random() * 20000000) + 1000000;
  const randE = Math.floor(Math.random() * 5000000);
  const randD = Math.floor(Math.random() * 3000000);
  const randS = Math.floor(Math.random() * 2000000);
  const randG = Math.floor(Math.random() * 2000000);

  const randP: FinancialProfile = {
    ...qaProfile,
    monthly_income: randIncome,
    monthly_essential_expenses: randE,
    monthly_debt_payments: randD,
    monthly_safety_allocation: randS,
    goal_state: 'active',
    goal_monthly_allocation: randG,
  };

  const randB: MonthlyRoleBreakdown = {
    ...emptyBreakdown,
    flexiblePaid: Math.floor(Math.random() * 10000000),
    essentialPaid: Math.floor(Math.random() * 7000000),
    debtPaid: Math.floor(Math.random() * 4000000),
    safetyPaid: Math.floor(Math.random() * 3000000),
    goalPaid: Math.floor(Math.random() * 3000000),
  };

  const res = computeSafeToSpend(randP, randB);
  assert.strictEqual(res.status, 'ready');
  assert.strictEqual(res.amount! - res.shortfall, res.rawAmount!, `Property Display - Shortfall === Raw violated on iteration ${i}`);
}
console.log('✓ Display - Shortfall === Raw in 1000 randomized property iterations.');

console.log('All P1 calculation engine self-checks PASSED!');
