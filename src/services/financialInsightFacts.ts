import {
  BuildFinancialInsightFactsInput,
  FinancialInsightFacts,
} from '../models/financialInsights';

export function buildFinancialInsightFacts(
  input: BuildFinancialInsightFactsInput
): FinancialInsightFacts {
  return {
    periodKey: input.periodKey,
    safeToSpend: {
      status: input.safeToSpend.status,
      shortfall: input.safeToSpend.shortfall,
      missingProfileFields: [...input.safeToSpend.missingProfileFields],
    },
    financialPosition: {
      status: input.financialPosition.status,
      netCashFlow: input.financialPosition.netCashFlow,
      observedInflow: input.financialPosition.observedInflow,
      observedOutflow: input.financialPosition.observedOutflow,
    },
    unclassifiedCount: Math.max(0, input.unclassifiedCount),
    goals: input.goals.map((goal) => ({
      id: goal.id,
      name: goal.name,
      status: goal.status,
      is_target_met: goal.is_target_met,
      deadline_status: goal.deadline_status,
      projected_months: goal.projected_months,
      target_date: goal.target_date,
      current_progress: goal.current_progress,
      target_amount: goal.target_amount,
    })),
  };
}
