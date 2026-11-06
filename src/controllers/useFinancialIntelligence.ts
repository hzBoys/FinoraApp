/**
 * useFinancialIntelligence (P1 Core User Value)
 *
 * Pure composition controller hook consuming snapshots from:
 * - useFinancialProfile
 * - useTransactions
 * - usePortfolio
 * - useBudget
 *
 * Zero redundant network calls or database fetches.
 */

import { useMemo } from 'react';
import { Account, Budget, Tx } from '../models/types';
import {
  FinancialProfile,
  FinancialMetrics,
  SafeToSpendResult,
  FinancialPositionResult,
  MonthlyRoleBreakdown,
} from '../models/financialIntelligence';
import {
  aggregateMonthToDateRoles,
  computeSafeToSpend,
  computeFinancialPosition,
  computeFinancialMetrics,
  resolveEffectiveRole,
} from '../services/financialCalculationEngine';
import { getCurrentPeriodKey, getPeriodKeyFromDate } from '../utils/date';

export type UseFinancialIntelligenceParams = {
  userId?: string | number;
  profile: FinancialProfile | null;
  transactions: Tx[];
  accounts: Account[];
  budget: Budget;
  isLoadingProfile?: boolean;
};

export type UseFinancialIntelligenceReturn = {
  safeToSpend: SafeToSpendResult;
  financialPosition: FinancialPositionResult;
  roleBreakdown: MonthlyRoleBreakdown;
  metrics: FinancialMetrics;
  unclassifiedTransactions: Tx[];
  unclassifiedCount: number;
  isReady: boolean;
};

export function useFinancialIntelligence(
  params: UseFinancialIntelligenceParams
): UseFinancialIntelligenceReturn {
  const { profile, transactions, accounts, budget } = params;

  const currentPeriodKey = useMemo(() => getCurrentPeriodKey(), []);

  const roleBreakdown = useMemo(() => {
    return aggregateMonthToDateRoles(transactions, currentPeriodKey);
  }, [transactions, currentPeriodKey]);

  const safeToSpend = useMemo(() => {
    return computeSafeToSpend(profile, roleBreakdown);
  }, [profile, roleBreakdown]);

  const financialPosition = useMemo(() => {
    const hasTransactionsThisPeriod = transactions.some(
      (t) => getPeriodKeyFromDate(t.date) === currentPeriodKey
    );
    return computeFinancialPosition(roleBreakdown, hasTransactionsThisPeriod);
  }, [roleBreakdown, transactions, currentPeriodKey]);

  const metrics = useMemo(() => {
    return computeFinancialMetrics({
      profile,
      transactions,
      accounts,
      budget,
      periodKey: currentPeriodKey,
    });
  }, [profile, transactions, accounts, budget, currentPeriodKey]);

  const unclassifiedTransactions = useMemo(() => {
    return transactions.filter((t) => {
      if (t.income) return false;
      if (getPeriodKeyFromDate(t.date) !== currentPeriodKey) return false;
      const resolved = resolveEffectiveRole(t, t.category_financial_role);
      return resolved.role === 'unknown';
    });
  }, [transactions, currentPeriodKey]);

  return {
    safeToSpend,
    financialPosition,
    roleBreakdown,
    metrics,
    unclassifiedTransactions,
    unclassifiedCount: roleBreakdown.unknownSpendingCount,
    isReady: safeToSpend.status === 'ready',
  };
}
