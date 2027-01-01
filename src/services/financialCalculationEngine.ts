/**
 * Financial Calculation Engine (P0.2)
 *
 * Pure, deterministic, side-effect-free functions.
 * No LLM, no thresholds, no status labels — only metric primitives.
 *
 * Rules:
 * - null input → null output (never coerce to 0 silently)
 * - Division by zero → null
 * - Methodology Pending Validation markers on thresholds not yet set
 * - All inputs typed — no implicit fallbacks
 */

import { Account, Budget, Tx, FinancialRole } from '../models/types';
import {
  FinancialProfile,
  FinancialMetrics,
  SafeToSpendResult,
  SafeToSpendBreakdown,
  FinancialPositionResult,
  MonthlyRoleBreakdown,
} from '../models/financialIntelligence';
import {
  FinancialGoal,
  DeadlineStatus,
  GoalsSummary,
  GoalTradeOffImpact,
} from '../models/financialGoals';
import { getPeriodKeyFromDate } from '../utils/date';

// ─── Primitive Helpers (exported for unit testing) ────────────────────────────

/** Safe division. Returns null if denominator is 0 or null. */
export function safeDivide(numerator: number, denominator: number | null): number | null {
  if (denominator === null || denominator === 0) return null;
  return numerator / denominator;
}

/** Percentage = (part / whole) * 100. null if whole = 0 or null. */
export function safePercent(part: number, whole: number | null): number | null {
  const ratio = safeDivide(part, whole);
  return ratio !== null ? Math.round(ratio * 100 * 10) / 10 : null;
}

// ─── Observed Transaction Metrics ─────────────────────────────────────────────

/**
 * Sum of income transactions for a given period.
 * Observed inflow only — MUST NOT be used as declared monthly income.
 */
export function calcObservedMonthlyInflow(transactions: Tx[], periodKey: string): number {
  return transactions
    .filter((t) => t.income && getPeriodKeyFromDate(t.date) === periodKey)
    .reduce((sum, t) => sum + t.amount, 0);
}

/**
 * Sum of kebutuhan + gaya_hidup spending for a given period.
 * Transfer excluded from spending total.
 */
export function calcObservedMonthlySpending(transactions: Tx[], periodKey: string): number {
  return transactions
    .filter(
      (t) =>
        !t.income &&
        t.cat !== 'Transfer' &&
        getPeriodKeyFromDate(t.date) === periodKey
    )
    .reduce((sum, t) => sum + t.amount, 0);
}

/**
 * Discretionary spending = Belanja + Hiburan (gaya_hidup proxy from transactions).
 */
export function calcDiscretionarySpending(transactions: Tx[], periodKey: string): number {
  return transactions
    .filter(
      (t) =>
        !t.income &&
        ['Belanja', 'Hiburan'].includes(t.cat) &&
        getPeriodKeyFromDate(t.date) === periodKey
    )
    .reduce((sum, t) => sum + t.amount, 0);
}

// ─── Portfolio / Liquidity ─────────────────────────────────────────────────────

/**
 * Available Liquidity = sum of bank + ewallet balances.
 * Investasi excluded — treated as non-liquid.
 */
export function calcAvailableLiquidity(accounts: Account[]): number {
  return accounts
    .filter((a) => a.tipe === 'bank' || a.tipe === 'ewallet')
    .reduce((sum, a) => sum + a.saldo, 0);
}

/**
 * Net Worth = total_assets - total_liabilities.
 * total_liabilities not available in current schema → returns null.
 * Will be non-null once debt tracking is introduced.
 * Methodology Pending Validation.
 */
export function calcNetWorth(accounts: Account[]): null {
  // ponytail: liabilities not in schema yet — returns null until debt table exists (P5+)
  void accounts;
  return null;
}

// ─── Declared Profile Metrics ─────────────────────────────────────────────────

/**
 * Net Cash Flow = monthly_income - observed_spending - monthly_debt_payments
 * null if monthly_income not declared.
 *
 * Uses declared income (not observed inflow) as the base.
 */
export function calcNetCashFlow(
  monthlyIncome: number | null,
  observedSpending: number,
  monthlyDebtPayments: number | null
): number | null {
  if (monthlyIncome === null) return null;
  const debt = monthlyDebtPayments ?? 0;
  return monthlyIncome - observedSpending - debt;
}

/**
 * Savings Capacity = max(0, monthly_income - monthly_essential_expenses - monthly_debt_payments)
 * Structural capacity, not actual savings behavior.
 * null if monthly_income or monthly_essential_expenses not declared.
 */
export function calcSavingsCapacity(
  monthlyIncome: number | null,
  monthlyEssentialExpenses: number | null,
  monthlyDebtPayments: number | null
): number | null {
  if (monthlyIncome === null || monthlyEssentialExpenses === null) return null;
  const debt = monthlyDebtPayments ?? 0;
  return Math.max(0, monthlyIncome - monthlyEssentialExpenses - debt);
}

/**
 * Savings Rate = (monthly_income - observed_spending - debt_payments) / monthly_income * 100
 * Uses declared income as denominator.
 * null if monthly_income not declared or = 0.
 * Methodology Pending Validation: target threshold not set.
 */
export function calcSavingsRate(
  monthlyIncome: number | null,
  observedSpending: number,
  monthlyDebtPayments: number | null
): number | null {
  if (monthlyIncome === null || monthlyIncome === 0) return null;
  const debt = monthlyDebtPayments ?? 0;
  const actualSavings = monthlyIncome - observedSpending - debt;
  return safePercent(actualSavings, monthlyIncome);
}

/**
 * Expense-to-Income Ratio = observed_spending / monthly_income * 100
 * null if monthly_income not declared.
 * Methodology Pending Validation.
 */
export function calcExpenseToIncomeRatio(
  observedSpending: number,
  monthlyIncome: number | null
): number | null {
  return safePercent(observedSpending, monthlyIncome);
}

/**
 * Debt-to-Income Ratio = monthly_debt_payments / monthly_income * 100
 * Uses declared debt payments — NOT Tagihan transaction category.
 * null if monthly_income not declared.
 * Methodology Pending Validation.
 */
export function calcDebtToIncomeRatio(
  monthlyDebtPayments: number | null,
  monthlyIncome: number | null
): number | null {
  if (monthlyDebtPayments === null) return null;
  return safePercent(monthlyDebtPayments, monthlyIncome);
}

/**
 * Emergency Fund Coverage = emergency_fund / monthly_essential_expenses (in months)
 * Denominator = declared essential expenses (NOT actual spending).
 * null if either not declared or essential_expenses = 0.
 * Methodology Pending Validation: target months (3–6) not finalized.
 */
export function calcEmergencyFundCoverage(
  emergencyFund: number | null,
  monthlyEssentialExpenses: number | null
): number | null {
  if (emergencyFund === null || monthlyEssentialExpenses === null) return null;
  const months = safeDivide(emergencyFund, monthlyEssentialExpenses);
  return months !== null ? Math.round(months * 10) / 10 : null;
}

/**
 * Budget Utilization = observed_spending / total_anggaran * 100
 * Returns 0 if no budget set (total_anggaran = 0).
 */
export function calcBudgetUtilization(
  observedSpending: number,
  budget: Budget
): number {
  if (budget.total_anggaran <= 0) return 0;
  return Math.round((observedSpending / budget.total_anggaran) * 100 * 10) / 10;
}

/**
 * Unallocated Cash = availableLiquidity - essential_expenses - debt_payments - goal_allocation
 * null if monthly_essential_expenses not declared.
 */
export function calcUnallocatedCash(
  availableLiquidity: number,
  monthlyEssentialExpenses: number | null,
  monthlyDebtPayments: number | null,
  goalMonthlyAllocation: number | null
): number | null {
  if (monthlyEssentialExpenses === null) return null;
  const debt = monthlyDebtPayments ?? 0;
  const goal = goalMonthlyAllocation ?? 0;
  return Math.max(
    0,
    availableLiquidity - monthlyEssentialExpenses - debt - goal
  );
}

// ─── Composite: Full Metrics Object ───────────────────────────────────────────

/**
 * Compute all financial metrics from available inputs.
 * Any metric with insufficient declared data returns null.
 * Never fabricates values. Never falls back silently to observed inflow for declared income.
 */
export function computeFinancialMetrics(params: {
  profile: FinancialProfile | null;
  transactions: Tx[];
  accounts: Account[];
  budget: Budget;
  periodKey: string;
}): FinancialMetrics {
  const { profile, transactions, accounts, budget, periodKey } = params;

  const monthlyIncome = profile?.monthly_income ?? null;
  const monthlyEssentialExpenses = profile?.monthly_essential_expenses ?? null;
  const monthlyDebtPayments = profile?.monthly_debt_payments ?? 0;
  const emergencyFund = profile?.emergency_fund ?? null;
  const goalMonthlyAllocation = profile?.goal_monthly_allocation ?? 0;

  const observedMonthlyInflow = calcObservedMonthlyInflow(transactions, periodKey);
  const observedMonthlySpending = calcObservedMonthlySpending(transactions, periodKey);
  const discretionarySpending = calcDiscretionarySpending(transactions, periodKey);
  const availableLiquidity = calcAvailableLiquidity(accounts);

  return {
    netCashFlow: calcNetCashFlow(monthlyIncome, observedMonthlySpending, monthlyDebtPayments),
    savingsCapacity: calcSavingsCapacity(monthlyIncome, monthlyEssentialExpenses, monthlyDebtPayments),
    savingsRate: calcSavingsRate(monthlyIncome, observedMonthlySpending, monthlyDebtPayments),
    expenseToIncomeRatio: calcExpenseToIncomeRatio(observedMonthlySpending, monthlyIncome),
    debtToIncomeRatio: calcDebtToIncomeRatio(monthlyDebtPayments, monthlyIncome),
    emergencyFundCoverage: calcEmergencyFundCoverage(emergencyFund, monthlyEssentialExpenses),
    budgetUtilization: calcBudgetUtilization(observedMonthlySpending, budget),
    discretionarySpending,
    availableLiquidity,
    unallocatedCash: calcUnallocatedCash(
      availableLiquidity,
      monthlyEssentialExpenses,
      monthlyDebtPayments,
      goalMonthlyAllocation
    ),
    netWorth: calcNetWorth(accounts),
    observedMonthlyInflow,
    observedMonthlySpending,
  };
}

// ─── P1 Financial Roles & Safe-to-Spend Engine ───────────────────────────────

export type ResolvedRoleInfo = {
  role: FinancialRole;
  source: 'override' | 'category' | 'income_fallback' | 'unknown_fallback';
  isDirectionConflict: boolean;
  conflictDetail?: string;
};

const SYSTEM_CATEGORY_DEFAULT_ROLES: Record<string, FinancialRole> = {
  pemasukan: 'income',
  transfer: 'transfer',
  makan: 'essential',
  transportasi: 'essential',
  belanja: 'flexible',
  hiburan: 'flexible',
  tagihan: 'unknown',
};

const OUTGOING_ROLES: readonly FinancialRole[] = [
  'essential',
  'flexible',
  'debt',
  'safety_contribution',
  'goal_contribution',
];

/**
 * Pure role resolver.
 * Precedence: tx.financial_role_override > categoryDefaultRole (if not unknown) > (tx.income ? 'income' : 'unknown')
 * Conflict rules: transfer excluded; outgoing income -> unknown outgoing; incoming outgoing-roles -> unknown incoming.
 */
export function resolveEffectiveRole(
  tx: Tx,
  categoryDefaultRole?: FinancialRole
): ResolvedRoleInfo {
  let candidate: FinancialRole;
  let source: ResolvedRoleInfo['source'];

  if (tx.financial_role_override !== undefined && tx.financial_role_override !== null) {
    candidate = tx.financial_role_override;
    source = 'override';
  } else if (categoryDefaultRole !== undefined && categoryDefaultRole !== 'unknown') {
    candidate = categoryDefaultRole;
    source = 'category';
  } else if (tx.cat && SYSTEM_CATEGORY_DEFAULT_ROLES[tx.cat.trim().toLowerCase()] !== undefined) {
    candidate = SYSTEM_CATEGORY_DEFAULT_ROLES[tx.cat.trim().toLowerCase()];
    source = 'category';
  } else if (tx.income) {
    candidate = 'income';
    source = 'income_fallback';
  } else {
    candidate = 'unknown';
    source = 'unknown_fallback';
  }

  // Conflict rules
  if (candidate === 'transfer') {
    return { role: 'transfer', source, isDirectionConflict: false };
  }

  if (!tx.income && candidate === 'income') {
    return {
      role: 'unknown',
      source,
      isDirectionConflict: true,
      conflictDetail: 'Pengeluaran tidak dapat memiliki peran pemasukan',
    };
  }

  if (tx.income && OUTGOING_ROLES.includes(candidate)) {
    return {
      role: 'unknown',
      source,
      isDirectionConflict: true,
      conflictDetail: 'Pemasukan tidak dapat memiliki peran pengeluaran',
    };
  }

  return { role: candidate, source, isDirectionConflict: false };
}

/** Alias for backward compatibility / plan spec */
export const resolveTransactionRole = (params: {
  income: boolean;
  cat?: string;
  category_financial_role?: FinancialRole;
  financial_role_override?: FinancialRole | null;
}): ResolvedRoleInfo => {
  const dummyTx: Tx = {
    id: 'temp',
    name: '',
    date: '',
    cat: params.cat || '',
    amount: 0,
    income: params.income,
    financial_role_override: params.financial_role_override,
    category_financial_role: params.category_financial_role,
  };
  return resolveEffectiveRole(dummyTx, params.category_financial_role);
};

/**
 * Pure month-to-date role aggregator.
 * Computes E_paid, D_paid, F_paid, S_paid, G_paid, I_observed, U_out (count + total), U_in.
 */
export function aggregateMonthToDateRoles(
  transactions: Tx[],
  periodKey: string
): MonthlyRoleBreakdown {
  let incomeObserved = 0;
  let essentialPaid = 0;
  let flexiblePaid = 0;
  let debtPaid = 0;
  let safetyPaid = 0;
  let goalPaid = 0;
  let transferPaid = 0;
  let unknownSpending = 0;
  let unknownSpendingCount = 0;
  let unknownInflow = 0;
  let unknownInflowCount = 0;
  let directionConflictCount = 0;

  for (const tx of transactions) {
    if (getPeriodKeyFromDate(tx.date) !== periodKey) {
      continue;
    }

    const resolved = resolveEffectiveRole(tx, tx.category_financial_role);
    if (resolved.isDirectionConflict) {
      directionConflictCount++;
    }

    switch (resolved.role) {
      case 'transfer':
        transferPaid += tx.amount;
        break;
      case 'income':
        incomeObserved += tx.amount;
        break;
      case 'essential':
        essentialPaid += tx.amount;
        break;
      case 'flexible':
        flexiblePaid += tx.amount;
        break;
      case 'debt':
        debtPaid += tx.amount;
        break;
      case 'safety_contribution':
        safetyPaid += tx.amount;
        break;
      case 'goal_contribution':
        goalPaid += tx.amount;
        break;
      case 'unknown':
      default:
        if (tx.income) {
          unknownInflow += tx.amount;
          unknownInflowCount++;
        } else {
          unknownSpending += tx.amount;
          unknownSpendingCount++;
        }
        break;
    }
  }

  return {
    periodKey,
    incomeObserved,
    essentialPaid,
    flexiblePaid,
    debtPaid,
    safetyPaid,
    goalPaid,
    transferPaid,
    unknownSpending,
    unknownSpendingCount,
    unknownInflow,
    unknownInflowCount,
    directionConflictCount,
  };
}

/** Alias for plan spec */
export const calcMonthlyRoleBreakdown = aggregateMonthToDateRoles;

/**
 * Pure Safe-to-Spend evaluator.
 * Status: incomplete_profile if profile missing/incomplete.
 * Status: methodology_pending if income_stability === 'fluktuatif'.
 * Status: classification_required if mtdRoles.unknownSpendingCount > 0.
 * Status: ready:
 *   Raw = I - F_paid - max(E, E_paid) - max(D, D_paid) - max(S, S_paid) - max(G, G_paid)
 *   Display = max(0, Raw)
 *   Shortfall = max(0, -Raw)
 */
export function computeSafeToSpend(
  profile: FinancialProfile | null,
  mtdRoles: MonthlyRoleBreakdown,
  goals?: FinancialGoal[]
): SafeToSpendResult {
  const missingProfileFields: (keyof FinancialProfile)[] = [];

  if (!profile || profile.monthly_income === null || profile.monthly_income <= 0) {
    missingProfileFields.push('monthly_income');
  }
  if (!profile || profile.monthly_essential_expenses === null || profile.monthly_essential_expenses <= 0) {
    missingProfileFields.push('monthly_essential_expenses');
  }
  if (!profile || profile.monthly_debt_payments === null) {
    missingProfileFields.push('monthly_debt_payments');
  }
  if (!profile || profile.monthly_safety_allocation === null) {
    missingProfileFields.push('monthly_safety_allocation');
  }

  const hasGoalsTableRecords = Array.isArray(goals) && goals.length > 0;
  if (!hasGoalsTableRecords) {
    if (
      !profile ||
      profile.goal_state === 'unanswered' ||
      (profile.goal_state === 'active' && profile.goal_monthly_allocation === null)
    ) {
      missingProfileFields.push('goal_state');
    }
  }

  if (missingProfileFields.length > 0) {
    return {
      readiness: 'incomplete_profile',
      status: 'incomplete_profile',
      amount: null,
      shortfall: 0,
      rawAmount: null,
      breakdown: null,
      unclassifiedCount: mtdRoles.unknownSpendingCount,
      missingProfileFields,
      reasonText: 'Lengkapi profil keuangan untuk mengaktifkan batas aman belanja.',
    };
  }

  // Profile is complete from here on
  const validProfile = profile!;

  if (validProfile.income_stability === 'fluktuatif') {
    return {
      readiness: 'methodology_pending',
      status: 'methodology_pending',
      amount: null,
      shortfall: 0,
      rawAmount: null,
      breakdown: null,
      unclassifiedCount: mtdRoles.unknownSpendingCount,
      missingProfileFields: [],
      reasonText: 'Metodologi batas aman untuk penghasilan fluktuatif sedang dalam pengembangan.',
    };
  }

  if (mtdRoles.unknownSpendingCount > 0) {
    return {
      readiness: 'classification_required',
      status: 'classification_required',
      amount: null,
      shortfall: 0,
      rawAmount: null,
      breakdown: null,
      unclassifiedCount: mtdRoles.unknownSpendingCount,
      missingProfileFields: [],
      reasonText: `Terdapat ${mtdRoles.unknownSpendingCount} transaksi belanja yang belum diklasifikasikan perannya.`,
    };
  }

  // Ready state
  const I = validProfile.monthly_income!;
  const F_paid = mtdRoles.flexiblePaid;
  const E = validProfile.monthly_essential_expenses!;
  const E_paid = mtdRoles.essentialPaid;
  const D = validProfile.monthly_debt_payments ?? 0;
  const D_paid = mtdRoles.debtPaid;
  const S = validProfile.monthly_safety_allocation ?? 0;
  const S_paid = mtdRoles.safetyPaid;

  let G = 0;
  let goalPlannedSource: 'goals_table' | 'legacy_profile' = 'legacy_profile';
  let activeGoalsCount = 0;

  if (hasGoalsTableRecords) {
    goalPlannedSource = 'goals_table';
    const activeGoals = (goals || []).filter((g) => g.status === 'in_progress');
    activeGoalsCount = activeGoals.length;
    G = activeGoals.reduce((sum, g) => sum + g.monthly_allocation, 0);
  } else {
    goalPlannedSource = 'legacy_profile';
    G = validProfile.goal_state === 'active' ? (validProfile.goal_monthly_allocation ?? 0) : 0;
    activeGoalsCount =
      validProfile.goal_state === 'active' && (validProfile.goal_monthly_allocation ?? 0) > 0 ? 1 : 0;
  }
  const G_paid = mtdRoles.goalPaid;

  const essentialProtected = Math.max(E, E_paid);
  const debtProtected = Math.max(D, D_paid);
  const safetyProtected = Math.max(S, S_paid);
  const goalProtected = Math.max(G, G_paid);

  const rawSafeToSpend =
    I - F_paid - essentialProtected - debtProtected - safetyProtected - goalProtected;
  const displaySafeToSpend = Math.max(0, rawSafeToSpend);
  const shortfall = Math.max(0, -rawSafeToSpend);

  const totalPlannedCommitments = E + D + S + G;
  const hasConstraintCollision = I < totalPlannedCommitments;
  const collisionShortfall = hasConstraintCollision ? totalPlannedCommitments - I : 0;

  const breakdown: SafeToSpendBreakdown = {
    income: I,
    flexiblePaid: F_paid,
    essentialPaid: E_paid,
    debtPaid: D_paid,
    safetyPaid: S_paid,
    goalPaid: G_paid,
    essentialPlanned: E,
    debtPlanned: D,
    safetyPlanned: S,
    goalPlanned: G,
    essentialProtected,
    debtProtected,
    safetyProtected,
    goalProtected,
    rawSafeToSpend,
    displaySafeToSpend,
    shortfall,
    goalPlannedSource,
    activeGoalsCount,
  };

  return {
    readiness: 'ready',
    status: 'ready',
    amount: displaySafeToSpend,
    shortfall,
    rawAmount: rawSafeToSpend,
    breakdown,
    unclassifiedCount: 0,
    missingProfileFields: [],
    reasonText:
      shortfall > 0 ? 'Pengeluaran melebihi batas aman bulan ini' : 'Batas aman belanja aktif',
    hasConstraintCollision,
    collisionShortfall,
  };
}

/** Alias for plan spec */
export const calcSafeToSpend = computeSafeToSpend;

/**
 * Pure Financial Position factual evaluator.
 * Status: partial if U_out.count > 0.
 * Status: recorded_cash_flow_surplus, deficit, balanced, incomplete.
 */
export function computeFinancialPosition(
  mtdRoles: MonthlyRoleBreakdown,
  sourceStatus?: { hasTransactions?: boolean; hasProfileIncome?: boolean } | boolean
): FinancialPositionResult {
  const hasTransactions =
    typeof sourceStatus === 'boolean'
      ? sourceStatus
      : (sourceStatus?.hasTransactions ??
        (mtdRoles.incomeObserved > 0 ||
          mtdRoles.essentialPaid +
            mtdRoles.flexiblePaid +
            mtdRoles.debtPaid +
            mtdRoles.safetyPaid +
            mtdRoles.goalPaid +
            mtdRoles.unknownSpending >
            0));

  if (!hasTransactions) {
    return {
      status: 'incomplete',
      label: 'Belum Ada Transaksi',
      factualStatement: 'Belum ada catatan mutasi transaksi pada periode ini.',
      observedInflow: mtdRoles.incomeObserved,
      observedOutflow: 0,
      netCashFlow: null,
      unclassifiedSpendingCount: mtdRoles.unknownSpendingCount,
    };
  }

  if (mtdRoles.unknownSpendingCount > 0) {
    const totalOutflow =
      mtdRoles.essentialPaid +
      mtdRoles.flexiblePaid +
      mtdRoles.debtPaid +
      mtdRoles.safetyPaid +
      mtdRoles.goalPaid +
      mtdRoles.unknownSpending;

    return {
      status: 'partial',
      label: 'Data Arus Kas Parsial',
      factualStatement: `Terdapat ${mtdRoles.unknownSpendingCount} transaksi belanja belum terklasifikasi; arus kas belum dapat dipastikan secara final.`,
      observedInflow: mtdRoles.incomeObserved,
      observedOutflow: totalOutflow,
      netCashFlow: null,
      unclassifiedSpendingCount: mtdRoles.unknownSpendingCount,
    };
  }

  const observedInflow = mtdRoles.incomeObserved;
  const observedOutflow =
    mtdRoles.essentialPaid +
    mtdRoles.flexiblePaid +
    mtdRoles.debtPaid +
    mtdRoles.safetyPaid +
    mtdRoles.goalPaid;
  const netCashFlow = observedInflow - observedOutflow;

  if (netCashFlow > 0) {
    return {
      status: 'recorded_cash_flow_surplus',
      label: 'Surplus Arus Kas',
      factualStatement: `Pemasukan tercatat (Rp${observedInflow.toLocaleString('id-ID')}) melebihi pengeluaran (Rp${observedOutflow.toLocaleString('id-ID')}) sebesar Rp${netCashFlow.toLocaleString('id-ID')}.`,
      observedInflow,
      observedOutflow,
      netCashFlow,
      unclassifiedSpendingCount: 0,
    };
  }

  if (netCashFlow < 0) {
    return {
      status: 'recorded_cash_flow_deficit',
      label: 'Defisit Arus Kas',
      factualStatement: `Pengeluaran tercatat (Rp${observedOutflow.toLocaleString('id-ID')}) melebihi pemasukan (Rp${observedInflow.toLocaleString('id-ID')}) sebesar Rp${Math.abs(netCashFlow).toLocaleString('id-ID')}.`,
      observedInflow,
      observedOutflow,
      netCashFlow,
      unclassifiedSpendingCount: 0,
    };
  }

  return {
    status: 'recorded_cash_flow_balanced',
    label: 'Arus Kas Seimbang',
    factualStatement: `Total pemasukan dan pengeluaran tercatat bernilai seimbang (Rp${observedInflow.toLocaleString('id-ID')}).`,
    observedInflow,
    observedOutflow,
    netCashFlow: 0,
    unclassifiedSpendingCount: 0,
  };
}

/** Alias for plan spec */
export const calcFinancialPosition = (
  profile: FinancialProfile | null,
  breakdown: MonthlyRoleBreakdown,
  hasTransactions: boolean
): FinancialPositionResult => {
  return computeFinancialPosition(breakdown, {
    hasTransactions,
    hasProfileIncome: Boolean(profile?.monthly_income && profile.monthly_income > 0),
  });
};

// ─── Goal-Based Intelligence (P2) ─────────────────────────────────────────────

/**
 * Deterministic Goal Progress Calculation.
 * Sums initial_progress + all outgoing transactions attributed to goal.id with goal_contribution role.
 * Non-goal_contribution and income transactions are strictly excluded.
 */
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

/**
 * Deterministic Goal Projection.
 * Derives remaining target, progress percentage, projected months, projected date, and deadline status.
 */
/** Calendar date as YYYY-MM-DD in *local* time, without the UTC shift of toISOString. */
export function toLocalIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Add whole months on local calendar dates. Day-of-month clamps to the target
 * month's last day, so 31 Jan + 1 month = 28/29 Feb instead of overflowing into
 * March. No UTC conversion: the stored value is a date, not an instant.
 */
export function addMonthsClamped(date: Date, months: number): Date {
  const year = date.getFullYear();
  const month = date.getMonth() + months;
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(date.getDate(), lastDay));
}

/**
 * Monthly setoran needed to finish within the remaining months. A deadline
 * already reached (or today) demands the whole remaining amount now, so the
 * card never divides by zero.
 */
export function requiredMonthly(remaining: number, monthsLeft: number): number {
  return monthsLeft > 0 ? Math.ceil(remaining / monthsLeft) : Math.max(0, remaining);
}

/** Whole months between two local calendar dates, rounded up (any partial month counts). */
function monthsBetweenCeil(from: Date, to: Date): number {
  const months =
    (to.getFullYear() - from.getFullYear()) * 12 +
    (to.getMonth() - from.getMonth()) +
    (to.getDate() > from.getDate() ? 1 : 0);
  return Math.max(0, months);
}

export function calcGoalProjection(
  goal: FinancialGoal,
  progress: number,
  referenceDate: Date = new Date()
): {
  remainingTarget: number;
  progressPercentage: number;
  projectedMonths: number | null;
  projectedCompletionDate: string | null;
  /** Months left until target_date; null when the goal has no deadline. */
  monthsUntilDeadline: number | null;
  deadlineStatus: DeadlineStatus;
  isTargetMet: boolean;
} {
  const remainingTarget = Math.max(0, goal.target_amount - progress);
  const isTargetMet = progress >= goal.target_amount;
  const progressPercentage =
    goal.target_amount > 0
      ? Math.min(100, Math.round((progress / goal.target_amount) * 1000) / 10)
      : 100;

  // Deadline is calendar-only: all comparisons happen in local time.
  const monthsUntilDeadline = goal.target_date
    ? monthsBetweenCeil(
        new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate()),
        (() => {
          const [y, m, d] = goal.target_date!.split('-').map(Number);
          return new Date(y, m - 1, d);
        })()
      )
    : null;

  if (remainingTarget === 0 || isTargetMet) {
    return {
      remainingTarget: 0,
      progressPercentage: 100,
      projectedMonths: 0,
      projectedCompletionDate: toLocalIsoDate(referenceDate),
      monthsUntilDeadline,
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
      monthsUntilDeadline,
      // Without a deadline nothing can be "late"; with one, an unreachable pace is.
      deadlineStatus: goal.target_date ? 'DELAYED' : 'NO_DEADLINE',
      isTargetMet: false,
    };
  }

  const projectedMonths = Math.ceil(remainingTarget / goal.monthly_allocation);

  let deadlineStatus: DeadlineStatus = 'NO_DEADLINE';
  if (goal.target_date) {
    // "Late" only when the pace needs more months than are left before the
    // deadline; the deadline itself does not change the pace estimate.
    deadlineStatus =
      monthsUntilDeadline !== null && projectedMonths <= monthsUntilDeadline
        ? 'ON_TRACK'
        : 'DELAYED';
  }

  return {
    remainingTarget,
    progressPercentage,
    projectedMonths,
    projectedCompletionDate: toLocalIsoDate(addMonthsClamped(referenceDate, projectedMonths)),
    monthsUntilDeadline,
    deadlineStatus,
    isTargetMet: false,
  };
}

/**
 * Goals summary aggregation.
 * Computes active, completed, paused counts, total progress and canonical G_total.
 */
export function calcGoalsSummary(
  goals: FinancialGoal[],
  legacyProfile?: FinancialProfile | null
): GoalsSummary {
  const totalGoalsCount = goals.length;
  const activeGoals = goals.filter((g) => g.status === 'in_progress');
  const completedGoalsCount = goals.filter((g) => g.status === 'completed').length;
  const pausedGoalsCount = goals.filter((g) => g.status === 'paused').length;

  let totalMonthlyAllocation = 0;
  if (goals.length > 0) {
    totalMonthlyAllocation = activeGoals.reduce((sum, g) => sum + g.monthly_allocation, 0);
  } else {
    totalMonthlyAllocation =
      legacyProfile?.goal_state === 'active' ? (legacyProfile?.goal_monthly_allocation ?? 0) : 0;
  }

  const totalTargetAmount = goals.reduce((sum, g) => sum + g.target_amount, 0);
  const totalCurrentProgress = goals.reduce((sum, g) => sum + g.initial_progress, 0);

  return {
    totalGoalsCount,
    activeGoalsCount: activeGoals.length,
    completedGoalsCount,
    pausedGoalsCount,
    totalMonthlyAllocation,
    totalTargetAmount,
    totalCurrentProgress,
  };
}

/**
 * Goal trade-off calculator.
 * Evaluates how modifying a goal's allocation affects Safe-to-Spend, constraint collisions,
 * and completion projection.
 */
export function calcGoalTradeOff(
  goals: FinancialGoal[],
  profile: FinancialProfile | null,
  mtdRoles: MonthlyRoleBreakdown,
  targetGoalId: string,
  newAllocation: number,
  referenceDate: Date = new Date()
): GoalTradeOffImpact | null {
  const targetGoal = goals.find((g) => g.id === targetGoalId);
  if (!targetGoal) return null;

  const originalResult = computeSafeToSpend(profile, mtdRoles, goals);

  const modifiedGoals = goals.map((g) =>
    g.id === targetGoalId ? { ...g, monthly_allocation: Math.max(0, newAllocation) } : g
  );
  const modifiedResult = computeSafeToSpend(profile, mtdRoles, modifiedGoals);

  const origProj = calcGoalProjection(targetGoal, targetGoal.initial_progress, referenceDate);
  const newProj = calcGoalProjection(
    { ...targetGoal, monthly_allocation: Math.max(0, newAllocation) },
    targetGoal.initial_progress,
    referenceDate
  );

  const origAmount = originalResult.amount ?? 0;
  const newAmount = modifiedResult.amount ?? 0;

  return {
    goalId: targetGoalId,
    originalAllocation: targetGoal.monthly_allocation,
    newAllocation: Math.max(0, newAllocation),
    deltaSafeToSpend: newAmount - origAmount,
    newShortfall: modifiedResult.shortfall,
    originalProjectedMonths: origProj.projectedMonths,
    newProjectedMonths: newProj.projectedMonths,
    originalProjectedDate: origProj.projectedCompletionDate,
    newProjectedDate: newProj.projectedCompletionDate,
    hasCollision: modifiedResult.hasConstraintCollision ?? false,
  };
}
