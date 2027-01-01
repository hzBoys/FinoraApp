import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AssistantCtaAction,
  AssistantDataMinContext,
  AssistantPresentation,
  FinoraAssistantState,
} from '../models/financialAssistant';
import {
  FinancialInsightFacts,
  FinoraInsight,
} from '../models/financialInsights';
import {
  buildAssistantContext,
  resolveAssistantPresentation,
} from '../services/financialAssistantContext';
import {
  getDeterministicFallback,
  shouldBypassAi,
} from '../services/financialAssistantFallback';
import { fetchAssistantExplanation } from '../services/financialAssistantService';

export type UseFinancialAssistantParams = {
  insight?: FinoraInsight | null;
  insights?: readonly FinoraInsight[];
  facts?: FinancialInsightFacts | null;
  profileIncomplete?: boolean;
  unclassifiedTxCount?: number;
  onAction?: (action: AssistantCtaAction) => void;
};

export function isAsyncResponseCurrent(
  activeGen: number,
  responseGen: number,
  activeInsightId: string,
  responseInsightId: string
): boolean {
  return activeGen === responseGen && activeInsightId === responseInsightId;
}

export function useFinancialAssistant(
  params: UseFinancialAssistantParams
): FinoraAssistantState {
  const topInsight: FinoraInsight | null = useMemo(() => {
    if (params.insight) return params.insight;
    if (params.insights && params.insights.length > 0) return params.insights[0];
    return null;
  }, [params.insight, params.insights]);

  const presentation: AssistantPresentation | null = useMemo(() => {
    if (!topInsight) return null;
    return resolveAssistantPresentation(topInsight, params.facts);
  }, [topInsight, params.facts]);

  const context: AssistantDataMinContext | null = useMemo(() => {
    if (!topInsight || !params.facts || !presentation) return null;
    return buildAssistantContext(topInsight, params.facts, presentation);
  }, [topInsight, params.facts, presentation]);

  const bypass = useMemo(() => {
    if (!topInsight) return false;
    return (
      shouldBypassAi(topInsight.type) ||
      Boolean(params.profileIncomplete) ||
      (params.unclassifiedTxCount ?? 0) > 0
    );
  }, [topInsight, params.profileIncomplete, params.unclassifiedTxCount]);

  const deterministic = useMemo(() => {
    if (!topInsight) return '';
    return getDeterministicFallback(topInsight);
  }, [topInsight]);

  const [refreshCount, setRefreshCount] = useState(0);
  const requestGenRef = useRef(0);

  const insightKey = topInsight
    ? `${topInsight.id}:${topInsight.metric.amount ?? topInsight.metric.count ?? ''}:${refreshCount}`
    : '';

  const [asyncState, setAsyncState] = useState<{
    key: string;
    loading: boolean;
    explanation: string;
    echoedEvidenceIds: string[];
    isFallback: boolean;
    error: string | null;
  }>({
    key: '',
    loading: false,
    explanation: '',
    echoedEvidenceIds: [],
    isFallback: false,
    error: null,
  });

  useEffect(() => {
    if (!topInsight || !presentation || !context || bypass) {
      return;
    }

    const currentGen = ++requestGenRef.current;
    const requestedInsightId = topInsight.id;

    fetchAssistantExplanation(context, presentation)
      .then((res) => {
        if (!isAsyncResponseCurrent(requestGenRef.current, currentGen, topInsight.id, requestedInsightId)) {
          return;
        }
        setAsyncState({
          key: insightKey,
          loading: false,
          explanation: res.explanation,
          echoedEvidenceIds: res.echoedEvidenceIds,
          isFallback: res.isFallback,
          error: res.error ?? null,
        });
      })
      .catch((err) => {
        if (!isAsyncResponseCurrent(requestGenRef.current, currentGen, topInsight.id, requestedInsightId)) {
          return;
        }
        setAsyncState({
          key: insightKey,
          loading: false,
          explanation: deterministic,
          echoedEvidenceIds: presentation.allowedEvidence.map((e) => e.id),
          isFallback: true,
          error: err?.message || 'Error fetching assistant explanation',
        });
      });

    return () => {
      requestGenRef.current++;
    };
  }, [topInsight, presentation, context, bypass, insightKey, deterministic]);

  const refresh = useCallback(() => {
    setRefreshCount((c) => c + 1);
  }, []);

  const { onAction } = params;
  const triggerAction = useCallback(() => {
    if (presentation?.cta?.action && onAction) {
      onAction(presentation.cta.action);
    }
  }, [presentation, onAction]);

  return useMemo<FinoraAssistantState>(() => {
    if (!topInsight || !presentation) {
      return {
        insight: null,
        presentation: null,
        explanation: '',
        echoedEvidenceIds: [],
        isLoading: false,
        loading: false,
        isFallback: false,
        error: null,
        refresh,
        triggerAction,
      };
    }

    if (bypass || !context) {
      return {
        insight: topInsight,
        presentation,
        explanation: deterministic,
        echoedEvidenceIds: presentation.allowedEvidence.map((e) => e.id),
        isLoading: false,
        loading: false,
        isFallback: true,
        error: null,
        refresh,
        triggerAction,
      };
    }

    const isCurrentKey = asyncState.key === insightKey;
    const isLoading = !isCurrentKey;
    const explanation = isCurrentKey && asyncState.explanation ? asyncState.explanation : deterministic;
    const echoedEvidenceIds =
      isCurrentKey && asyncState.echoedEvidenceIds.length > 0
        ? asyncState.echoedEvidenceIds
        : presentation.allowedEvidence.map((e) => e.id);
    const isFallback = isCurrentKey ? asyncState.isFallback : true;

    return {
      insight: topInsight,
      presentation,
      explanation,
      echoedEvidenceIds,
      isLoading,
      loading: isLoading,
      isFallback,
      error: asyncState.error,
      refresh,
      triggerAction,
    };
  }, [topInsight, presentation, bypass, context, deterministic, asyncState, insightKey, refresh, triggerAction]);
}

export const useFinoraAssistant = useFinancialAssistant;
