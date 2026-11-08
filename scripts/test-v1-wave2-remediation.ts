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

import {
  calculateBudgetSummary,
  isBudgetConsumptionTx,
} from '../src/controllers/useBudget';
import {
  formatRupiahInput,
  parseRupiahInput,
} from '../src/utils/currency';
import { Tx } from '../src/models/types';

console.log('====================================================');
console.log('FINORA V1 STABILIZATION: REMEDIATION WAVE 2 SUITE');
console.log('====================================================\n');

// ============================================================================
// PART 1: BUDGET SEMANTICS & AGGREGATION INVARIANTS (V1-HIGH-002 & V1-MED-002)
// ============================================================================
console.log('--- 1. Testing Budget Consumption Eligibility & Aggregation ---');

const basePeriod = '2026-11';

// 1. Budgeted Makan Rp100.000 -> Makan used +100.000, totalUsed +100.000, unbudgetedUsed unchanged
const tx1: Tx = { id: 't1', name: 'Nasi Padang', date: '2026-11-01', cat: 'Makan', amount: 100000, income: false };
const res1 = calculateBudgetSummary([tx1], 3000000);
const makanCat1 = res1.categorySpendings.find(c => c.key === 'Makan');
assertStrictEqual(makanCat1?.used, 100000, 'Makan used should be 100.000');
assertStrictEqual(res1.budgetedUsed, 100000, 'budgetedUsed should be 100.000');
assertStrictEqual(res1.unbudgetedUsed, 0, 'unbudgetedUsed should be 0');
assertStrictEqual(res1.totalUsed, 100000, 'totalUsed should be 100.000');

// 2. Pendidikan Rp200.000 role essential -> unbudgetedUsed +200.000, totalUsed +200.000
const tx2: Tx = {
  id: 't2',
  name: 'Kursus Online',
  date: '2026-11-02',
  cat: 'Pendidikan',
  amount: 200000,
  income: false,
  financial_role_override: 'essential',
};
const res2 = calculateBudgetSummary([tx2], 3000000);
assertStrictEqual(res2.budgetedUsed, 0, 'budgetedUsed should be 0');
assertStrictEqual(res2.unbudgetedUsed, 200000, 'Pendidikan must be counted in unbudgetedUsed');
assertStrictEqual(res2.totalUsed, 200000, 'totalUsed must reflect unbudgeted consumption');

// 3. Custom category Rp150.000 role flexible -> unbudgetedUsed +150.000
const tx3: Tx = {
  id: 't3',
  name: 'Koleksi Hobi',
  date: '2026-11-03',
  cat: 'Hobi Kustom',
  amount: 150000,
  income: false,
  financial_role_override: 'flexible',
};
const res3 = calculateBudgetSummary([tx3], 3000000);
assertStrictEqual(res3.unbudgetedUsed, 150000);
assertStrictEqual(res3.totalUsed, 150000);

// 4. Transfer Rp500.000 -> totalUsed +0
const tx4: Tx = {
  id: 't4',
  name: 'Transfer Rekening',
  date: '2026-11-04',
  cat: 'Transfer',
  amount: 500000,
  income: false,
  financial_role_override: 'transfer',
};
assertStrictEqual(isBudgetConsumptionTx(tx4), false, 'Transfer must not be consumption eligible');
const res4 = calculateBudgetSummary([tx4], 3000000);
assertStrictEqual(res4.totalUsed, 0, 'Transfer must not affect totalUsed');

// 5. goal_contribution Rp500.000 -> totalUsed +0
const tx5: Tx = {
  id: 't5',
  name: 'Nabung Rumah',
  date: '2026-11-05',
  cat: 'Tabungan',
  amount: 500000,
  income: false,
  financial_role_override: 'goal_contribution',
  goal_id: 'g-1',
};
assertStrictEqual(isBudgetConsumptionTx(tx5), false, 'Goal contribution must not be budget consumption');
const res5 = calculateBudgetSummary([tx5], 3000000);
assertStrictEqual(res5.totalUsed, 0, 'Goal contribution must have 0 impact on budget totalUsed');

// 6. safety_contribution Rp500.000 -> totalUsed +0
const tx6: Tx = {
  id: 't6',
  name: 'Dana Darurat Bulanan',
  date: '2026-11-06',
  cat: 'Transfer',
  amount: 500000,
  income: false,
  financial_role_override: 'safety_contribution',
};
assertStrictEqual(isBudgetConsumptionTx(tx6), false, 'Safety contribution must not be budget consumption');
const res6 = calculateBudgetSummary([tx6], 3000000);
assertStrictEqual(res6.totalUsed, 0);

// 7. Income Rp5.000.000 -> totalUsed +0
const tx7: Tx = { id: 't7', name: 'Gaji', date: '2026-11-01', cat: 'Pemasukan', amount: 5000000, income: true };
assertStrictEqual(isBudgetConsumptionTx(tx7), false, 'Income must not be consumption');
const res7 = calculateBudgetSummary([tx7], 3000000);
assertStrictEqual(res7.totalUsed, 0);

// 8. Unknown outgoing Rp100.000 (non-transfer) -> unbudgetedUsed +100.000 (Prudence rule)
const tx8: Tx = {
  id: 't8',
  name: 'Pembelian Tak Dikenal',
  date: '2026-11-07',
  cat: 'Toko Serba Ada',
  amount: 100000,
  income: false,
  // no override, unresolved
};
assertStrictEqual(isBudgetConsumptionTx(tx8), true, 'Unknown outgoing must be included prudently');
const res8 = calculateBudgetSummary([tx8], 3000000);
assertStrictEqual(res8.unbudgetedUsed, 100000, 'Unknown non-transfer outgoing must enter unbudgeted');
assertStrictEqual(res8.totalUsed, 100000);

// 9. Budgeted + Unbudgeted: budgeted = 800.000, unbudgeted = 200.000 -> totalUsed = 1.000.000
const comboTxs: Tx[] = [
  { id: 'c1', name: 'Makan', date: '2026-11-01', cat: 'Makan', amount: 500000, income: false },
  { id: 'c2', name: 'Transport', date: '2026-11-02', cat: 'Transportasi', amount: 300000, income: false },
  { id: 'c3', name: 'Buku', date: '2026-11-03', cat: 'Pendidikan', amount: 200000, income: false, financial_role_override: 'essential' },
];
const resCombo = calculateBudgetSummary(comboTxs, 3000000);
assertStrictEqual(resCombo.budgetedUsed, 800000);
assertStrictEqual(resCombo.unbudgetedUsed, 200000);
assertStrictEqual(resCombo.totalUsed, 1000000, 'totalUsed must exactly equal budgetedUsed + unbudgetedUsed');
assertStrictEqual(resCombo.totalRemaining, 2000000);
assertStrictEqual(resCombo.overbudgetAmount, 0);

// 10. No double counting: sum of categorySpendings.used + unbudgetedUsed === totalUsed
let manualSum = 0;
for (const c of resCombo.categorySpendings) {
  manualSum += c.used;
}
assertStrictEqual(manualSum + resCombo.unbudgetedUsed, resCombo.totalUsed, 'Zero double counting verified');

console.log('✓ Budget consumption eligibility and aggregation tests PASSED.\n');

// ============================================================================
// PART 2: DEBT BACKWARD COMPATIBILITY TEST
// ============================================================================
console.log('--- 2. Testing Debt Backward Compatibility (DEBT BUDGET SEMANTIC DEFERRED DECISION) ---');

const debtTagihanTx: Tx = {
  id: 'd1',
  name: 'Cicilan Motor',
  date: '2026-11-08',
  cat: 'Tagihan',
  amount: 450000,
  income: false,
  financial_role_override: 'debt',
};
const resDebt = calculateBudgetSummary([debtTagihanTx], 3000000);
const tagihanCat = resDebt.categorySpendings.find(c => c.key === 'Tagihan');
// Preserved behavior: Tagihan expense with role debt continues to be counted in Tagihan for V1 backward compatibility
assertStrictEqual(tagihanCat?.used, 450000, 'Debt under category Tagihan preserved in Tagihan pos');
assertStrictEqual(resDebt.budgetedUsed, 450000);
assertStrictEqual(resDebt.unbudgetedUsed, 0);
assertStrictEqual(resDebt.totalUsed, 450000);
console.log('✓ Debt backward-compatible Tagihan behavior verified.\n');

// ============================================================================
// PART 3: OVERBUDGET & ZERO BUDGET TESTS
// ============================================================================
console.log('--- 3. Testing Overbudget & Zero Budget Invariants ---');

// Overbudget scenario: Budget = 3.000.000, Budgeted = 2.800.000, Unbudgeted = 500.000
const overbudgetTxs: Tx[] = [
  { id: 'ob1', name: 'Makan', date: '2026-11-01', cat: 'Makan', amount: 1500000, income: false },
  { id: 'ob2', name: 'Belanja', date: '2026-11-02', cat: 'Belanja', amount: 1300000, income: false },
  { id: 'ob3', name: 'Pendidikan', date: '2026-11-03', cat: 'Pendidikan', amount: 500000, income: false },
];
const resOver = calculateBudgetSummary(overbudgetTxs, 3000000);
assertStrictEqual(resOver.budgetedUsed, 2800000);
assertStrictEqual(resOver.unbudgetedUsed, 500000);
assertStrictEqual(resOver.totalUsed, 3300000);
assertStrictEqual(resOver.totalRemaining, 0, 'Remaining must be clamped to 0 when overbudget');
assertStrictEqual(resOver.overbudgetAmount, 300000, 'overbudgetAmount must be 300.000');
assertStrictEqual(resOver.totalPct, 110, 'totalPct must be 110%');
assertTrue(!isNaN(resOver.totalPct) && isFinite(resOver.totalPct), 'totalPct must be valid finite number');

// Zero budget scenario: Budget = 0 with totalUsed = 500.000
const zeroBudgetTxs: Tx[] = [
  { id: 'zb1', name: 'Makan', date: '2026-11-01', cat: 'Makan', amount: 500000, income: false },
];
const resZero = calculateBudgetSummary(zeroBudgetTxs, 0);
assertStrictEqual(resZero.totalUsed, 500000);
assertStrictEqual(resZero.totalPct, 0, 'Zero budget must produce totalPct = 0 without divide by zero');
assertStrictEqual(resZero.totalRemaining, 0);
assertStrictEqual(resZero.overbudgetAmount, 500000);
assertTrue(!isNaN(resZero.totalPct) && isFinite(resZero.totalPct), 'No NaN or Infinity on zero budget');

console.log('✓ Overbudget and Zero Budget invariants PASSED.\n');

// ============================================================================
// PART 4: V1-MED-001 CURRENCY FORMATTER & PARSER INVARIANTS
// ============================================================================
console.log('--- 4. Testing V1-MED-001: Negative Currency Handling ---');

// Positive values preserved
assertStrictEqual(formatRupiahInput(50000), '50.000');
assertStrictEqual(formatRupiahInput('50000'), '50.000');
assertStrictEqual(formatRupiahInput('50.000'), '50.000');
assertStrictEqual(parseRupiahInput('50.000'), 50000);
assertStrictEqual(parseRupiahInput('50000'), 50000);

// Negative values preserved
assertStrictEqual(formatRupiahInput(-50000), '-50.000', 'formatRupiahInput(-50000) must preserve minus sign');
assertStrictEqual(formatRupiahInput('-50000'), '-50.000');
assertStrictEqual(formatRupiahInput('-50.000'), '-50.000');
assertStrictEqual(parseRupiahInput('-50.000'), -50000, 'parseRupiahInput("-50.000") must return -50000');
assertStrictEqual(parseRupiahInput('-50000'), -50000);

// Zero & boundary
assertStrictEqual(formatRupiahInput(0), '0');
assertStrictEqual(formatRupiahInput('0'), '0');
assertStrictEqual(parseRupiahInput('0'), 0);
assertStrictEqual(parseRupiahInput(''), 0);
assertStrictEqual(formatRupiahInput(''), '');
assertStrictEqual(parseRupiahInput('invalid'), 0);

console.log('✓ V1-MED-001 Currency Formatter & Parser invariants PASSED.\n');

console.log('====================================================');
console.log('🎉 ALL WAVE 2 REMEDIATION REGRESSION TESTS PASSED!');
console.log('====================================================');
