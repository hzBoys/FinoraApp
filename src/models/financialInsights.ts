import {
  FinancialPositionResult,
  SafeToSpendResult,
} from './financialIntelligence';
import { GoalWithProjection } from './financialGoals';

export type InsightType =
  | 'financial_profile_incomplete'
  | 'transaction_classification_required'
  | 'safe_to_spend_shortfall'
  | 'recorded_cash_flow_deficit'
  | 'goal_delayed'
  | 'goal_unprojectable'
  | 'goal_target_reached'
  | 'recorded_cash_flow_surplus';

export type InsightGroup = 'needs_attention' | 'opportunity' | 'progress';

export type InsightPriorityFamily =
  | 'data_readiness'
  | 'commitment_capacity'
  | 'recorded_financial_flow'
  | 'goal_viability'
  | 'progress_positive_current_state';

export type InsightSubject =
  | { kind: 'global'; id: 'current_period' }
  | { kind: 'goal'; id: string; name: string };

export type InsightMetric = {
  label: string;
  amount?: number;
  count?: number;
  periodKey?: string;
};

export type FinoraInsight = {
  id: `${InsightType}:${string}`;
  type: InsightType;
  group: InsightGroup;
  priorityFamily: InsightPriorityFamily;
  subject: InsightSubject;
  title: string;
  body: string;
  metric: InsightMetric;
};

export type FinancialInsightFacts = {
  periodKey: string;
  safeToSpend: Pick<SafeToSpendResult, 'status' | 'shortfall' | 'missingProfileFields'>;
  financialPosition: Pick<
    FinancialPositionResult,
    'status' | 'netCashFlow' | 'observedInflow' | 'observedOutflow'
  >;
  unclassifiedCount: number;
  goals: readonly Pick<
    GoalWithProjection,
    | 'id'
    | 'name'
    | 'status'
    | 'is_target_met'
    | 'deadline_status'
    | 'projected_months'
    | 'target_date'
    | 'current_progress'
    | 'target_amount'
  >[];
};

export type BuildFinancialInsightFactsInput = {
  periodKey: string;
  safeToSpend: SafeToSpendResult;
  financialPosition: FinancialPositionResult;
  unclassifiedCount: number;
  goals: readonly GoalWithProjection[];
};

export type FinancialInsightResult = {
  candidates: readonly FinoraInsight[];
  homeInsights: readonly FinoraInsight[];
};
