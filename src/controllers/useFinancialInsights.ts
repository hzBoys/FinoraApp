import { useMemo } from 'react';
import {
  FinancialMetrics,
  FinancialPositionResult,
  MonthlyRoleBreakdown,
  SafeToSpendResult,
} from '../models/financialIntelligence';
import { GoalWithProjection } from '../models/financialGoals';
import { FinancialInsightFacts, FinancialInsightResult } from '../models/financialInsights';
import { buildFinancialInsightFacts } from '../services/financialInsightFacts';
import { computeFinancialInsights } from '../services/financialInsightEngine';

export type UseFinancialInsightsParams = {
  roleBreakdown: MonthlyRoleBreakdown;
  safeToSpend: SafeToSpendResult;
  financialPosition: FinancialPositionResult;
  unclassifiedCount: number;
  metrics: FinancialMetrics;
  budget: { totalBudget: number; totalUsed: number };
  goals: readonly GoalWithProjection[];
};

export function useFinancialInsights(
  params: UseFinancialInsightsParams
): FinancialInsightResult & { facts: FinancialInsightFacts } {
  const facts = useMemo(
    () => buildFinancialInsightFacts({
      periodKey: params.roleBreakdown.periodKey,
      safeToSpend: params.safeToSpend,
      financialPosition: params.financialPosition,
      unclassifiedCount: params.unclassifiedCount,
      metrics: params.metrics,
      budget: params.budget,
      goals: params.goals,
    }),
    [
      params.roleBreakdown,
      params.safeToSpend,
      params.financialPosition,
      params.unclassifiedCount,
      params.metrics,
      params.budget,
      params.goals,
    ]
  );
  return useMemo(() => ({ ...computeFinancialInsights(facts), facts }), [facts]);
}
