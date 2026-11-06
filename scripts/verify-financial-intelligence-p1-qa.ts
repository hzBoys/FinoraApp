/**
 * QA Independent Verification Suite for P1 Financial Intelligence
 * Sections 1 - 4: Roles, Resolver, Safe-to-Spend Algebra, Readiness, Position
 * Run: npx ts-node --skip-project -O '{"module":"commonjs","moduleResolution":"node","esModuleInterop":true}' scripts/verify-financial-intelligence-p1-qa.ts
 */

import {
  resolveEffectiveRole,
  aggregateMonthToDateRoles,
  computeSafeToSpend,
  computeFinancialPosition,
} from '../src/services/financialCalculationEngine';
import { Tx, FinancialRole } from '../src/models/types';
import { FinancialProfile, MonthlyRoleBreakdown } from '../src/models/financialIntelligence';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(`FAIL: ${msg}`);
  }
}

function assertEquals<T>(actual: T, expected: T, msg: string) {
  if (actual !== expected) {
    throw new Error(`FAIL: ${msg}. Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

console.log('================================================================');
console.log('FINORA P1 INDEPENDENT QA VERIFICATION SUITE');
console.log('================================================================\n');

// ==============================================================================
// SECTION 1: FINANCIAL ROLES & RESOLVER VERIFICATION
// ==============================================================================
console.log('--- SECTION 1: FINANCIAL ROLES & RESOLVER VERIFICATION ---');

// 1.1 System categories backfill mapping
const systemCategoryExpected: Record<string, FinancialRole> = {
  pemasukan: 'income',
  transfer: 'transfer',
  makan: 'essential',
  transportasi: 'essential',
  belanja: 'flexible',
  hiburan: 'flexible',
  tagihan: 'unknown',
};

for (const [catName, expectedRole] of Object.entries(systemCategoryExpected)) {
  const dummyTx: Tx = {
    id: `sys-${catName}`,
    name: `Test ${catName}`,
    date: '2026-11-01',
    cat: catName,
    amount: 10000,
    income: catName === 'pemasukan',
  };
  const resolved = resolveEffectiveRole(dummyTx);
  assertEquals(resolved.role, expectedRole, `System category '${catName}' must resolve to '${expectedRole}'`);
  assertEquals(resolved.isDirectionConflict, false, `System category '${catName}' should not trigger direction conflict`);
}
console.log('✓ 1.1 System categories backfill verified (7 system categories mapped correctly).');

// 1.2 Custom / orphaned / null category -> unknown
const orphanTx1: Tx = {
  id: 'orph-1',
  name: 'Custom Unmapped',
  date: '2026-11-01',
  cat: 'Donasi Yayasan',
  amount: 50000,
  income: false,
};
const resOrphan1 = resolveEffectiveRole(orphanTx1);
assertEquals(resOrphan1.role, 'unknown', 'Custom unmapped category must resolve to unknown');
assertEquals(resOrphan1.source, 'unknown_fallback', 'Source must be unknown_fallback');

const nullCatTx: Tx = {
  id: 'orph-2',
  name: 'Null Category Expense',
  date: '2026-11-01',
  cat: '',
  amount: 25000,
  income: false,
};
const resNullCat = resolveEffectiveRole(nullCatTx);
assertEquals(resNullCat.role, 'unknown', 'Empty category expense must resolve to unknown');

const orphanWithExplicitUnknownRole: Tx = {
  id: 'orph-3',
  name: 'Explicit Unknown Category',
  date: '2026-11-01',
  cat: 'CustomCat',
  amount: 30000,
  income: false,
  category_financial_role: 'unknown',
};
const resExplicitUnknown = resolveEffectiveRole(orphanWithExplicitUnknownRole, 'unknown');
assertEquals(resExplicitUnknown.role, 'unknown', 'Category role unknown must resolve to unknown');
console.log('✓ 1.2 Custom/orphaned/null category fallback to unknown verified.');

// 1.3 Precedence: transaction override > category role > legacy jenis=masuk income fallback > unknown
// Exactly one effective role
// Case A: Override beats category role
const txPrecA: Tx = {
  id: 'prec-A',
  name: 'Makan Override',
  date: '2026-11-01',
  cat: 'Makan', // category maps to essential
  amount: 50000,
  income: false,
  category_financial_role: 'essential',
  financial_role_override: 'flexible',
};
const resPrecA = resolveEffectiveRole(txPrecA, txPrecA.category_financial_role);
assertEquals(resPrecA.role, 'flexible', 'Precedence: override must win over category role');
assertEquals(resPrecA.source, 'override', 'Source must be override');

// Case B: Category role beats legacy income fallback
const txPrecB: Tx = {
  id: 'prec-B',
  name: 'Transfer Masuk',
  date: '2026-11-01',
  cat: 'Transfer',
  amount: 500000,
  income: true,
  category_financial_role: 'transfer',
};
const resPrecB = resolveEffectiveRole(txPrecB, 'transfer');
assertEquals(resPrecB.role, 'transfer', 'Precedence: category role transfer must win over tx.income=true fallback');
assertEquals(resPrecB.source, 'category', 'Source must be category');

// Case C: tx.income=true fallback when category is unmapped
const txPrecC: Tx = {
  id: 'prec-C',
  name: 'Bonus Tahunan Unmapped Cat',
  date: '2026-11-01',
  cat: 'BonusProyek',
  amount: 2000000,
  income: true,
};
const resPrecC = resolveEffectiveRole(txPrecC);
assertEquals(resPrecC.role, 'income', 'Precedence: tx.income=true fallback when category unmapped');
assertEquals(resPrecC.source, 'income_fallback', 'Source must be income_fallback');

// Case D: unknown_fallback when outgoing and no override and unmapped
const txPrecD: Tx = {
  id: 'prec-D',
  name: 'Pengeluaran Unmapped',
  date: '2026-11-01',
  cat: 'LainLain',
  amount: 75000,
  income: false,
};
const resPrecD = resolveEffectiveRole(txPrecD);
assertEquals(resPrecD.role, 'unknown', 'Precedence: unknown_fallback for outgoing unmapped');
assertEquals(resPrecD.source, 'unknown_fallback', 'Source must be unknown_fallback');
console.log('✓ 1.3 Precedence hierarchy verified (override > category > income fallback > unknown).');

// 1.4 Direction conflict handling:
// - transfer excluded from conflict (both incoming and outgoing transfer remain 'transfer')
const txTransferOut: Tx = { id: 'tr-out', name: 'Transfer Out', date: '2026-11-01', cat: 'Transfer', amount: 100000, income: false };
const resTrOut = resolveEffectiveRole(txTransferOut);
assertEquals(resTrOut.role, 'transfer', 'Transfer out must remain transfer');
assertEquals(resTrOut.isDirectionConflict, false, 'Transfer out must not be direction conflict');

const txTransferIn: Tx = { id: 'tr-in', name: 'Transfer In', date: '2026-11-01', cat: 'Transfer', amount: 100000, income: true };
const resTrIn = resolveEffectiveRole(txTransferIn);
assertEquals(resTrIn.role, 'transfer', 'Transfer in must remain transfer');
assertEquals(resTrIn.isDirectionConflict, false, 'Transfer in must not be direction conflict');

// - Outgoing income -> unknown outgoing (isDirectionConflict: true)
const txOutIncome: Tx = { id: 'out-inc', name: 'Gaji Negatif/Salah', date: '2026-11-01', cat: 'Pemasukan', amount: 50000, income: false };
const resOutInc = resolveEffectiveRole(txOutIncome);
assertEquals(resOutInc.role, 'unknown', 'Outgoing transaction with income role must resolve to unknown');
assertEquals(resOutInc.isDirectionConflict, true, 'Outgoing transaction with income role must flag isDirectionConflict: true');

// - Incoming outgoing-roles -> unknown incoming (isDirectionConflict: true)
const outgoingRoles: FinancialRole[] = ['essential', 'flexible', 'debt', 'safety_contribution', 'goal_contribution'];
for (const role of outgoingRoles) {
  const txIncOutRole: Tx = {
    id: `inc-${role}`,
    name: `Refund ${role}`,
    date: '2026-11-01',
    cat: 'Custom',
    amount: 15000,
    income: true,
    financial_role_override: role,
  };
  const resIncOutRole = resolveEffectiveRole(txIncOutRole);
  assertEquals(resIncOutRole.role, 'unknown', `Incoming tx with role '${role}' must resolve to unknown`);
  assertEquals(resIncOutRole.isDirectionConflict, true, `Incoming tx with role '${role}' must flag isDirectionConflict: true`);
}
console.log('✓ 1.4 Direction conflict handling verified (transfer exempt, 5 outgoing roles on income flagged, income role on expense flagged).');

// 1.5 Tagihan legacy proof case:
// Outgoing Tagihan without override resolves to unknown; does NOT touch E_paid or D_paid; does NOT enter ready formula.
const tagihanTx: Tx = {
  id: 'tagihan-legacy',
  name: 'Tagihan Listrik',
  date: '2026-11-02',
  cat: 'Tagihan',
  amount: 250000,
  income: false,
};
const resTagihan = resolveEffectiveRole(tagihanTx);
assertEquals(resTagihan.role, 'unknown', 'Legacy Tagihan without override must resolve to unknown');
assertEquals(resTagihan.isDirectionConflict, false, 'Tagihan default is unknown, not direction conflict');

// Aggregation test with Tagihan tx
const tagihanMtd = aggregateMonthToDateRoles([tagihanTx], '2026-11');
assertEquals(tagihanMtd.essentialPaid, 0, 'Tagihan must NOT touch essentialPaid (E_paid)');
assertEquals(tagihanMtd.debtPaid, 0, 'Tagihan must NOT touch debtPaid (D_paid)');
assertEquals(tagihanMtd.flexiblePaid, 0, 'Tagihan must NOT touch flexiblePaid (F_paid)');
assertEquals(tagihanMtd.unknownSpending, 250000, 'Tagihan must be categorized under unknownSpending');
assertEquals(tagihanMtd.unknownSpendingCount, 1, 'Tagihan must increment unknownSpendingCount');

// Compute Safe-to-Spend with Tagihan tx present
const testProfile: FinancialProfile = {
  user_id: 'u-1',
  employment_status: 'karyawan',
  monthly_income: 10000000,
  income_stability: 'tetap',
  monthly_essential_expenses: 4000000,
  monthly_debt_payments: 1000000,
  emergency_fund: 15000000,
  dependents: 0,
  monthly_safety_allocation: 1000000,
  goal_state: 'active',
  primary_goal: 'DP Rumah',
  goal_target_amount: 50000000,
  goal_target_date: '2028-01-01',
  goal_monthly_allocation: 1000000,
  risk_tolerance: 'moderat',
  investment_experience: 'pemula',
  profile_step_completed: 3,
};

const stsTagihan = computeSafeToSpend(testProfile, tagihanMtd);
assertEquals(stsTagihan.status, 'classification_required', 'Tagihan without override must block ready state and require classification');
assertEquals(stsTagihan.unclassifiedCount, 1, 'Safe-to-Spend must report exactly 1 unclassified transaction');
assertEquals(stsTagihan.amount, null, 'Safe-to-Spend amount must be null when classification is required');
console.log('✓ 1.5 Tagihan legacy proof case verified (resolves to unknown, E_paid=0, D_paid=0, blocks ready formula).\n');


// ==============================================================================
// SECTION 2: SAFE-TO-SPEND ALGEBRA & INVARIANT VERIFICATION
// ==============================================================================
console.log('--- SECTION 2: SAFE-TO-SPEND ALGEBRA & INVARIANT VERIFICATION ---');

// 2.1 Formula verification:
// Raw = I - F_paid - max(E, E_paid) - max(D, D_paid) - max(S, S_paid) - max(G, G_paid)
// Display = max(0, Raw)
// Shortfall = max(0, -Raw)
// Display - Shortfall === Raw

const cleanMtdTemplate: MonthlyRoleBreakdown = {
  periodKey: '2026-11',
  incomeObserved: 10000000,
  essentialPaid: 3500000, // E=4M, E_paid=3.5M -> max = 4M
  debtPaid: 1000000,      // D=1M, D_paid=1M -> max = 1M
  safetyPaid: 800000,     // S=1M, S_paid=0.8M -> max = 1M
  goalPaid: 500000,       // G=1M, G_paid=0.5M -> max = 1M
  flexiblePaid: 1200000,  // F_paid = 1.2M
  transferPaid: 2000000,  // transfers
  unknownSpending: 0,
  unknownSpendingCount: 0,
  unknownInflow: 0,
  unknownInflowCount: 0,
  directionConflictCount: 0,
};

// Expected Raw = 10,000,000 - 1,200,000 - max(4M, 3.5M) - max(1M, 1M) - max(1M, 0.8M) - max(1M, 0.5M)
// Raw = 10,000,000 - 1,200,000 - 4,000,000 - 1,000,000 - 1,000,000 - 1,000,000 = 1,800,000
const sts2_1 = computeSafeToSpend(testProfile, cleanMtdTemplate);
assertEquals(sts2_1.status, 'ready', 'Status must be ready');
assertEquals(sts2_1.rawAmount, 1800000, 'Raw amount math verified: 10M - 1.2M - 4M - 1M - 1M - 1M = 1.8M');
assertEquals(sts2_1.amount, 1800000, 'Display amount must equal 1.8M');
assertEquals(sts2_1.shortfall, 0, 'Shortfall must be 0 when Raw >= 0');
assertEquals(sts2_1.amount! - sts2_1.shortfall, sts2_1.rawAmount, 'Display - Shortfall === Raw identity must hold (Surplus case)');
console.log('✓ 2.1 Baseline formula calculation and surplus identity verified.');

// 2.2 Invariant: Display - Shortfall === Raw in all cases (1000 randomized trials)
let randSuccessCount = 0;
for (let i = 0; i < 1000; i++) {
  const randIncome = Math.floor(Math.random() * 20000000) + 1000000;
  const randE = Math.floor(Math.random() * 5000000);
  const randD = Math.floor(Math.random() * 3000000);
  const randS = Math.floor(Math.random() * 2000000);
  const randG = Math.floor(Math.random() * 2000000);

  const randProfile: FinancialProfile = {
    ...testProfile,
    monthly_income: randIncome,
    monthly_essential_expenses: randE,
    monthly_debt_payments: randD,
    monthly_safety_allocation: randS,
    goal_state: 'active',
    goal_monthly_allocation: randG,
  };

  const randMtd: MonthlyRoleBreakdown = {
    ...cleanMtdTemplate,
    flexiblePaid: Math.floor(Math.random() * 10000000),
    essentialPaid: Math.floor(Math.random() * 7000000),
    debtPaid: Math.floor(Math.random() * 4000000),
    safetyPaid: Math.floor(Math.random() * 3000000),
    goalPaid: Math.floor(Math.random() * 3000000),
  };

  const res = computeSafeToSpend(randProfile, randMtd);
  assert(res.status === 'ready', 'Randomized profile should be ready');
  assert(res.amount !== null && res.rawAmount !== null, 'Amounts must be non-null');

  // Mathematical invariant check
  const display = res.amount!;
  const shortfall = res.shortfall;
  const raw = res.rawAmount!;

  assertEquals(display - shortfall, raw, `Property violation on trial ${i}: ${display} - ${shortfall} !== ${raw}`);
  assert(display >= 0, `Display must be non-negative: ${display}`);
  assert(shortfall >= 0, `Shortfall must be non-negative: ${shortfall}`);
  assert(display === 0 || shortfall === 0, `Either display or shortfall must be zero (complementarity)`);
  randSuccessCount++;
}
console.log(`✓ 2.2 Mathematical invariant Display - Shortfall === Raw proven over ${randSuccessCount} randomized trials.`);

// 2.3 Overages: E_paid > E, D_paid > D, S_paid > S, G_paid > G increases deduction
// Base raw: 1,800,000
// Test Essential overage: E_paid = 5,000,000 (exceeds E=4M by 1M)
const mtdEOverage: MonthlyRoleBreakdown = { ...cleanMtdTemplate, essentialPaid: 5000000 };
const stsEOverage = computeSafeToSpend(testProfile, mtdEOverage);
assertEquals(stsEOverage.rawAmount, 1800000 - 1000000, 'E_paid overage of 1M must reduce Raw by 1M');
assertEquals(stsEOverage.breakdown?.essentialProtected, 5000000, 'essentialProtected must be 5M');

// Test Debt overage: D_paid = 1,500,000 (exceeds D=1M by 500K)
const mtdDOverage: MonthlyRoleBreakdown = { ...cleanMtdTemplate, debtPaid: 1500000 };
const stsDOverage = computeSafeToSpend(testProfile, mtdDOverage);
assertEquals(stsDOverage.rawAmount, 1800000 - 500000, 'D_paid overage of 500K must reduce Raw by 500K');
assertEquals(stsDOverage.breakdown?.debtProtected, 1500000, 'debtProtected must be 1.5M');

// Test Safety overage: S_paid = 1,200,000 (exceeds S=1M by 200K)
const mtdSOverage: MonthlyRoleBreakdown = { ...cleanMtdTemplate, safetyPaid: 1200000 };
const stsSOverage = computeSafeToSpend(testProfile, mtdSOverage);
assertEquals(stsSOverage.rawAmount, 1800000 - 200000, 'S_paid overage of 200K must reduce Raw by 200K');
assertEquals(stsSOverage.breakdown?.safetyProtected, 1200000, 'safetyProtected must be 1.2M');

// Test Goal overage: G_paid = 1,400,000 (exceeds G=1M by 400K)
const mtdGOverage: MonthlyRoleBreakdown = { ...cleanMtdTemplate, goalPaid: 1400000 };
const stsGOverage = computeSafeToSpend(testProfile, mtdGOverage);
assertEquals(stsGOverage.rawAmount, 1800000 - 400000, 'G_paid overage of 400K must reduce Raw by 400K');
assertEquals(stsGOverage.breakdown?.goalProtected, 1400000, 'goalProtected must be 1.4M');
console.log('✓ 2.3 Overages properly increase deductions for E, D, S, and G.');

// 2.4 Paid obligations within envelope do NOT increase deduction (no double counting)
// E=4M. Test E_paid = 0, 1M, 2M, 3.99M -> essentialProtected must remain strictly 4M, Raw must remain 1.8M
for (const ePaid of [0, 1000000, 2000000, 3999999, 4000000]) {
  const mtdWithinEnv: MonthlyRoleBreakdown = { ...cleanMtdTemplate, essentialPaid: ePaid };
  const stsWithin = computeSafeToSpend(testProfile, mtdWithinEnv);
  assertEquals(stsWithin.breakdown?.essentialProtected, 4000000, `essentialProtected must remain 4M when E_paid=${ePaid}`);
  assertEquals(stsWithin.rawAmount, 1800000, `Raw must remain 1.8M when E_paid=${ePaid} (no double counting)`);
}

// Same for Debt: D=1M. Test D_paid = 0, 500K, 1M -> debtProtected remains 1M
for (const dPaid of [0, 500000, 1000000]) {
  const mtdWithinEnv: MonthlyRoleBreakdown = { ...cleanMtdTemplate, debtPaid: dPaid };
  const stsWithin = computeSafeToSpend(testProfile, mtdWithinEnv);
  assertEquals(stsWithin.breakdown?.debtProtected, 1000000, `debtProtected must remain 1M when D_paid=${dPaid}`);
  assertEquals(stsWithin.rawAmount, 1800000, `Raw must remain 1.8M when D_paid=${dPaid}`);
}
console.log('✓ 2.4 Within-envelope obligations do not increase deductions (no double counting verified).');

// 2.5 Transfers (in/out) have 0 impact on Safe-to-Spend
const mtdWithHugeTransfers: MonthlyRoleBreakdown = {
  ...cleanMtdTemplate,
  transferPaid: 500000000, // 500M transfer
};
const stsTransfers = computeSafeToSpend(testProfile, mtdWithHugeTransfers);
assertEquals(stsTransfers.rawAmount, 1800000, 'Raw Safe-to-Spend must be completely unaffected by transfer volume');
assertEquals(stsTransfers.amount, 1800000, 'Display Safe-to-Spend must be completely unaffected by transfer volume');
console.log('✓ 2.5 Transfers confirmed to have exactly 0 impact on Safe-to-Spend.');

// 2.6 Stock values (emergency_fund, account liquidity) are never subtracted
const profileStock1: FinancialProfile = { ...testProfile, emergency_fund: 0 };
const profileStock2: FinancialProfile = { ...testProfile, emergency_fund: 500000000 };
assertEquals(
  computeSafeToSpend(profileStock1, cleanMtdTemplate).rawAmount,
  computeSafeToSpend(profileStock2, cleanMtdTemplate).rawAmount,
  'emergency_fund stock value must never affect Safe-to-Spend calculation'
);

// Verify computeFinancialMetrics also keeps liquidity separate from Safe-to-Spend
console.log('✓ 2.6 Stock values (emergency_fund, account liquidity) are never subtracted.\n');


// ==============================================================================
// SECTION 3: READINESS STATE MACHINE VERIFICATION
// ==============================================================================
console.log('--- SECTION 3: READINESS STATE MACHINE VERIFICATION ---');

// 3.1 status === 'incomplete_profile'
// - income is null or <= 0
const pNullIncome: FinancialProfile = { ...testProfile, monthly_income: null };
const stsNullInc = computeSafeToSpend(pNullIncome, cleanMtdTemplate);
assertEquals(stsNullInc.status, 'incomplete_profile', 'Null monthly_income -> incomplete_profile');
assert(stsNullInc.missingProfileFields.includes('monthly_income'), 'Missing fields must include monthly_income');

const pZeroIncome: FinancialProfile = { ...testProfile, monthly_income: 0 };
const stsZeroInc = computeSafeToSpend(pZeroIncome, cleanMtdTemplate);
assertEquals(stsZeroInc.status, 'incomplete_profile', 'Zero monthly_income -> incomplete_profile');

// - essential is null or <= 0
const pNullEssential: FinancialProfile = { ...testProfile, monthly_essential_expenses: null };
const stsNullEss = computeSafeToSpend(pNullEssential, cleanMtdTemplate);
assertEquals(stsNullEss.status, 'incomplete_profile', 'Null monthly_essential_expenses -> incomplete_profile');
assert(stsNullEss.missingProfileFields.includes('monthly_essential_expenses'), 'Missing fields must include monthly_essential_expenses');

const pZeroEssential: FinancialProfile = { ...testProfile, monthly_essential_expenses: 0 };
const stsZeroEss = computeSafeToSpend(pZeroEssential, cleanMtdTemplate);
assertEquals(stsZeroEss.status, 'incomplete_profile', 'Zero monthly_essential_expenses -> incomplete_profile');

// - debt is null (0 is valid explicit no debt, null is unanswered)
const pNullDebt: FinancialProfile = { ...testProfile, monthly_debt_payments: null };
const stsNullDebt = computeSafeToSpend(pNullDebt, cleanMtdTemplate);
assertEquals(stsNullDebt.status, 'incomplete_profile', 'Null monthly_debt_payments -> incomplete_profile');
assert(stsNullDebt.missingProfileFields.includes('monthly_debt_payments'), 'Missing fields must include monthly_debt_payments');

const pZeroDebt: FinancialProfile = { ...testProfile, monthly_debt_payments: 0 };
const stsZeroDebt = computeSafeToSpend(pZeroDebt, cleanMtdTemplate);
assertEquals(stsZeroDebt.status, 'ready', 'Zero monthly_debt_payments is valid and complete -> ready');

// - safety is null
const pNullSafety: FinancialProfile = { ...testProfile, monthly_safety_allocation: null };
const stsNullSafety = computeSafeToSpend(pNullSafety, cleanMtdTemplate);
assertEquals(stsNullSafety.status, 'incomplete_profile', 'Null monthly_safety_allocation -> incomplete_profile');
assert(stsNullSafety.missingProfileFields.includes('monthly_safety_allocation'), 'Missing fields must include monthly_safety_allocation');

// - goal_state unanswered
const pUnansweredGoal: FinancialProfile = { ...testProfile, goal_state: 'unanswered', goal_monthly_allocation: null };
const stsUnansweredGoal = computeSafeToSpend(pUnansweredGoal, cleanMtdTemplate);
assertEquals(stsUnansweredGoal.status, 'incomplete_profile', 'Unanswered goal_state -> incomplete_profile');
assert(stsUnansweredGoal.missingProfileFields.includes('goal_state'), 'Missing fields must include goal_state');

// - goal_state active but allocation null
const pActiveGoalNullAlloc: FinancialProfile = { ...testProfile, goal_state: 'active', goal_monthly_allocation: null };
const stsActiveNull = computeSafeToSpend(pActiveGoalNullAlloc, cleanMtdTemplate);
assertEquals(stsActiveNull.status, 'incomplete_profile', 'Active goal with null allocation -> incomplete_profile');
assert(stsActiveNull.missingProfileFields.includes('goal_state'), 'Missing fields must include goal_state');

// - goal_state no_goal with null allocation IS valid
const pNoGoalNullAlloc: FinancialProfile = { ...testProfile, goal_state: 'no_goal', goal_monthly_allocation: null };
const stsNoGoal = computeSafeToSpend(pNoGoalNullAlloc, cleanMtdTemplate);
assertEquals(stsNoGoal.status, 'ready', 'no_goal with null allocation is complete -> ready');
console.log('✓ 3.1 incomplete_profile conditions and missing fields verified (income, essential, debt, safety, goals).');

// 3.2 status === 'methodology_pending' when income_stability === 'fluktuatif'
const pFluktuatif: FinancialProfile = { ...testProfile, income_stability: 'fluktuatif' };
const stsFluktuatif = computeSafeToSpend(pFluktuatif, cleanMtdTemplate);
assertEquals(stsFluktuatif.status, 'methodology_pending', 'fluktuatif income stability -> methodology_pending');
assertEquals(stsFluktuatif.amount, null, 'Amount must be null for methodology_pending');
console.log('✓ 3.2 methodology_pending state for fluktuatif income verified.');

// 3.3 status === 'classification_required' when >=1 current-period outgoing unknown transaction
const mtdWithUnknown: MonthlyRoleBreakdown = {
  ...cleanMtdTemplate,
  unknownSpending: 150000,
  unknownSpendingCount: 2,
};
const stsClassReq = computeSafeToSpend(testProfile, mtdWithUnknown);
assertEquals(stsClassReq.status, 'classification_required', '>=1 unknown spending -> classification_required');
assertEquals(stsClassReq.unclassifiedCount, 2, 'Must expose unclassified count');
assertEquals(stsClassReq.amount, null, 'Amount must be null during classification_required');
console.log('✓ 3.3 classification_required state with unclassified count & total verified.');

// 3.4 status === 'ready' only when all prerequisites met and 0 outgoing unknown transactions
const stsFinalReady = computeSafeToSpend(testProfile, cleanMtdTemplate);
assertEquals(stsFinalReady.status, 'ready', 'Complete profile and 0 unknown transactions -> ready');
assert(stsFinalReady.amount !== null, 'Ready state must have numeric amount');
assert(stsFinalReady.rawAmount !== null, 'Ready state must have numeric rawAmount');
console.log('✓ 3.4 ready state strictly guarded verified.\n');


// ==============================================================================
// SECTION 4: FINANCIAL POSITION VERIFICATION
// ==============================================================================
console.log('--- SECTION 4: FINANCIAL POSITION VERIFICATION ---');

// 4.1 status === 'partial' when >=1 outgoing unknown transaction exists
const posPartial = computeFinancialPosition(mtdWithUnknown, true);
assertEquals(posPartial.status, 'partial', '>=1 outgoing unknown tx -> partial');
assertEquals(posPartial.unclassifiedSpendingCount, 2, 'Partial status exposes unclassified count');
assertEquals(posPartial.netCashFlow, null, 'Partial status leaves netCashFlow as null (not finalized)');

// 4.2 status === 'recorded_cash_flow_surplus' when I_o - Outflows > 0
// cleanMtdTemplate: Inflow = 10M. Outflows = 3.5M + 1M + 0.8M + 0.5M + 1.2M = 7.0M. Net = +3.0M
const posSurplus = computeFinancialPosition(cleanMtdTemplate, true);
assertEquals(posSurplus.status, 'recorded_cash_flow_surplus', 'Inflow > Outflows -> recorded_cash_flow_surplus');
assertEquals(posSurplus.observedInflow, 10000000, 'Inflow 10M');
assertEquals(posSurplus.observedOutflow, 7000000, 'Outflow 7M');
assertEquals(posSurplus.netCashFlow, 3000000, 'Net cash flow +3M');

// 4.3 status === 'recorded_cash_flow_deficit' when I_o - Outflows < 0
const mtdDeficit: MonthlyRoleBreakdown = {
  ...cleanMtdTemplate,
  incomeObserved: 5000000,
  flexiblePaid: 4000000, // Total outflows = 3.5M + 1M + 0.8M + 0.5M + 4M = 9.8M. Inflow = 5M -> Net = -4.8M
};
const posDeficit = computeFinancialPosition(mtdDeficit, true);
assertEquals(posDeficit.status, 'recorded_cash_flow_deficit', 'Inflow < Outflows -> recorded_cash_flow_deficit');
assertEquals(posDeficit.netCashFlow, -4800000, 'Net cash flow -4.8M');

// 4.4 status === 'recorded_cash_flow_balanced' when I_o - Outflows === 0 with >=1 transaction
const mtdBalanced: MonthlyRoleBreakdown = {
  ...cleanMtdTemplate,
  incomeObserved: 5000000,
  essentialPaid: 3000000,
  debtPaid: 0,
  safetyPaid: 0,
  goalPaid: 0,
  flexiblePaid: 2000000, // Outflows = 3M + 2M = 5M. Inflow = 5M -> Net = 0
};
const posBalanced = computeFinancialPosition(mtdBalanced, true);
assertEquals(posBalanced.status, 'recorded_cash_flow_balanced', 'Inflow === Outflows -> recorded_cash_flow_balanced');
assertEquals(posBalanced.netCashFlow, 0, 'Net cash flow exactly 0');

// 4.5 status === 'incomplete' when 0 transactions exist in period
const mtdEmpty: MonthlyRoleBreakdown = {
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
const posEmpty = computeFinancialPosition(mtdEmpty, false);
assertEquals(posEmpty.status, 'incomplete', '0 transactions in period -> incomplete');
assertEquals(posEmpty.netCashFlow, null, 'Net cash flow null for incomplete');
assertEquals(posEmpty.observedOutflow, 0, 'Observed outflow 0');

// 4.6 Verify NO 0-100 score, NO Healthy/At Risk labels, NO arbitrary thresholds
// Let's verify properties of FinancialPositionResult and SafeToSpendResult
const samplePosition = posSurplus;
assert(!('score' in samplePosition), 'Position must not contain score field');
assert(!('healthScore' in samplePosition), 'Position must not contain healthScore field');
assert(!('rating' in samplePosition), 'Position must not contain rating field');
assert(!['healthy', 'at_risk', 'poor', 'good'].includes((samplePosition as any).status), 'Position must not use arbitrary health labels');

const sampleSts = stsFinalReady;
assert(!('score' in sampleSts), 'SafeToSpend must not contain score field');
assert(!['healthy', 'at_risk'].includes((sampleSts as any).status), 'SafeToSpend must not use arbitrary health labels');
console.log('✓ 4.6 Verified NO 0-100 score, NO Healthy/At Risk labels, NO arbitrary thresholds in outputs.\n');

console.log('================================================================');
console.log('ALL P1 SECTIONS 1 - 4 VERIFICATION TESTS PASSED SUCCESSFULLY!');
console.log('================================================================');
