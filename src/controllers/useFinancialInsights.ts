import { useMemo } from 'react';
import {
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
      goals: params.goals,
    }),
    [
      params.roleBreakdown,
      params.safeToSpend,
      params.financialPosition,
      params.unclassifiedCount,
      params.goals,
    ]
  );
  return useMemo(() => ({ ...computeFinancialInsights(facts), facts }), [facts]);
}
