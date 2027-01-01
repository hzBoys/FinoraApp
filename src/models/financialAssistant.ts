import {
  FinoraInsight,
  InsightGroup,
  InsightPriorityFamily,
  InsightType,
} from './financialInsights';

export type AssistantCtaAction =
  | 'NAVIGATE_PROFILE'
  | 'NAVIGATE_CLASSIFY'
  | 'NAVIGATE_GOALS'
  | 'VIEW_STS_BREAKDOWN'
  | 'VIEW_TRANSACTIONS'
  | 'NAVIGATE_BUDGET';

export type AssistantCta = {
  action: AssistantCtaAction;
  label: string;
};

export type AssistantEvidenceItem = {
  id: string;
  label: string;
  formattedValue: string;
};

export type AssistantPresentation = {
  headline: string;
  group: InsightGroup;
  priorityFamily: InsightPriorityFamily;
  metricLabel: string;
  metricValue?: string;
  statusBadge: string;
  cta: AssistantCta;
  caveats: string[];
  allowedEvidence: AssistantEvidenceItem[];
};

export type AssistantDataMinContext = {
  version: 'p4';
  insightId: string;
  insightType: InsightType;
  insightGroup: InsightGroup;
  headline: string;
  periodKey: string;
  keyMetric: {
    label: string;
    formattedValue?: string;
    rawValue?: number;
    count?: number;
  };
  supportingFacts: {
    safeToSpendShortfall?: number;
    netCashFlow?: number;
    cashFlowStatus?: string;
    unclassifiedCount?: number;
    goalInfo?: {
      categoryGeneric: string;
      isTargetMet: boolean;
      deadlineStatus?: string;
      projectedMonths?: number | null;
    };
  };
  allowedEvidence: AssistantEvidenceItem[];
};

export type AssistantAiRequest = {
  version: 'p4';
  insight_id?: string;
  context: AssistantDataMinContext;
};

export type AssistantAiResponse = {
  echoed_insight_id: string;
  natural_explanation: string;
  echoed_evidence_ids: string[];
};

export type FinoraAssistantState = {
  insight: FinoraInsight | null;
  presentation: AssistantPresentation | null;
  explanation: string;
  echoedEvidenceIds: string[];
  isLoading: boolean;
  loading?: boolean;
  isFallback: boolean;
  /** Why the AI narration is missing; null when it succeeded or was bypassed. */
  narrationError?: 'rate_limited' | 'failed' | null;
  /** True when refresh() has another same-priority insight to rotate to. */
  canRotate?: boolean;
  refresh: () => void;
  triggerAction?: () => void;
};
