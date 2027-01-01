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
  buildAssistantGreeting,
  getDeterministicFallback,
  shouldBypassAi,
  stripLeadingGreeting,
} from '../services/financialAssistantFallback';
import { fetchAssistantExplanation } from '../services/financialAssistantService';

export type UseFinancialAssistantParams = {
  insight?: FinoraInsight | null;
  insights?: readonly FinoraInsight[];
  facts?: FinancialInsightFacts | null;
  onAction?: (action: AssistantCtaAction) => void;
  /** Used only for the frontend greeting; never sent to the AI. */
  userName?: string;
};

/**
 * Candidates `refresh()` may rotate between.
 *
 * Rotates ACROSS priority families (that is the point of refresh — Tabi's
 * complaint was that it felt decorative when only one family had candidates),
 * but two rules stay absolute:
 *  - a `data_readiness` blocker is never rotated away; the pool is just itself;
 *  - `financial_state_recap` is a fallback, not a peer, so it only joins the
 *    pool when it is the only thing there.
 * Order is the engine's priority order — never re-sorted here.
 */
export function rotationCandidates(
  all: readonly FinoraInsight[],
  current: FinoraInsight | null
): readonly FinoraInsight[] {
  if (!current) return [];
  if (current.priorityFamily === 'data_readiness') return [current];

  // Real insights win the pool; a recap only rotates when nothing else exists.
  const nonRecap = all.filter((i) => i.type !== 'financial_state_recap');
  if (nonRecap.length > 0) return nonRecap;
  return all.length > 0 ? all : [current];
}

/**
 * Stable fingerprint of everything that decides which candidates exist and how
 * they rank. When it changes, any rotation the user did is stale and the card
 * must snap back to the top-priority insight.
 */
export function rotationSignature(
  insights: readonly FinoraInsight[]
): string {
  return insights
    .map((i) => `${i.id}:${i.metric.amount ?? ''}:${i.metric.count ?? ''}`)
    .join('|');
}

export function nextRotationInsight(
  all: readonly FinoraInsight[],
  current: FinoraInsight | null,
  index: number
): FinoraInsight | null {
  const pool = rotationCandidates(all, current);
  if (pool.length === 0) return null;
  if (pool.length === 1) return pool[0];
  // Keep the current insight as the anchor so refresh advances from it, not
  // from wherever the pool happens to start.
  const currentIndex = pool.findIndex((i) => i.id === current?.id);
  const base = currentIndex >= 0 ? currentIndex : 0;
  return pool[(base + index) % pool.length];
}

/**
 * AI is skipped only when the insight itself is a data-readiness blocker.
 * `profileIncomplete` / `unclassifiedTxCount` used to disable AI for EVERY
 * insight, which made refresh a no-op on things like emergency_fund_thin.
 * Those flags are also redundant: `transaction_classification_required` is only
 * emitted when unclassified > 0, and profile-incomplete is covered by
 * shouldBypassAi itself. Params stay in the type for callers, unused here.
 */
export function shouldBypassForInsight(insight: FinoraInsight | null): boolean {
  if (!insight) return false;
  return shouldBypassAi(insight.type);
}

/** Map a narration failure message to a UI-safe reason. */
export function classifyNarrationError(
  message: string | null | undefined
): 'rate_limited' | 'failed' | null {
  if (!message) return null;
  return /429|too many requests|rate[\s_-]?limit/i.test(message) ? 'rate_limited' : 'failed';
}

/**
 * Stable identity of an AI request. If this string is unchanged the narration
 * would be identical, so re-fetching buys nothing and costs quota.
 * `refreshCount` is part of it, so an explicit refresh still asks again.
 */
/**
 * Whether a narration response should be written to state.
 *
 * Acceptance is decided by the REQUEST KEY, not by a generation counter. A
 * stale generation only means "this effect run was cleaned up"; if the key is
 * unchanged the answer is still the right answer for the current insight, and
 * discarding it would leave the card on the deterministic text forever (the
 * key guard then prevents any retry).
 */
export function shouldApplyNarration(
  responseKey: string,
  currentKey: string,
  isMounted: boolean
): boolean {
  return isMounted && responseKey === currentKey;
}

export function narrationRequestKey(
  context: Pick<AssistantDataMinContext, 'insightId' | 'keyMetric'>,
  refreshCount: number
): string {
  const raw = context.keyMetric?.rawValue ?? '';
  const count = context.keyMetric?.count ?? '';
  return `${context.insightId}|${raw}|${count}|${refreshCount}`;
}

export function useFinancialAssistant(
  params: UseFinancialAssistantParams
): FinoraAssistantState {
  const signature = rotationSignature(params.insights ?? []);
  // The rotation is stored WITH the data shape it belongs to. When the shape
  // changes the stored index is stale by construction, so it is simply ignored
  // — no effect, no reset-on-render, and the card snaps back to the top insight.
  const [rotation, setRotation] = useState({ signature, index: 0 });
  const rotationIndex = rotation.signature === signature ? rotation.index : 0;

  const topInsight: FinoraInsight | null = useMemo(() => {
    const base = params.insight
      ? params.insight
      : params.insights && params.insights.length > 0
      ? params.insights[0]
      : null;
    if (!base || rotationIndex === 0) return base;
    // Rotation lives here, in the controller; the engine's ordering is untouched.
    return nextRotationInsight(params.insights ?? [], base, rotationIndex);
  }, [params.insight, params.insights, rotationIndex]);

  // Greeting is composed here, in the frontend: the AI never receives the name.
  const greeting = useMemo(
    () => (topInsight ? buildAssistantGreeting(params.userName, topInsight.type) : ''),
    [params.userName, topInsight]
  );
  /**
   * Drop any greeting the model or an older prompt already produced, then add
   * ours. Result can never carry two greetings.
   */
  const withGreeting = useCallback(
    (text: string) => {
      const body = stripLeadingGreeting(text);
      return greeting ? `${greeting} ${body}`.trim() : body;
    },
    [greeting]
  );

  const presentation: AssistantPresentation | null = useMemo(() => {
    if (!topInsight) return null;
    return resolveAssistantPresentation(topInsight, params.facts);
  }, [topInsight, params.facts]);

  const context: AssistantDataMinContext | null = useMemo(() => {
    if (!topInsight || !params.facts || !presentation) return null;
    return buildAssistantContext(topInsight, params.facts, presentation);
  }, [topInsight, params.facts, presentation]);

  const bypass = useMemo(() => shouldBypassForInsight(topInsight), [topInsight]);

  const deterministic = useMemo(() => {
    if (!topInsight) return '';
    return getDeterministicFallback(topInsight);
  }, [topInsight]);

  const [refreshCount, setRefreshCount] = useState(0);
  const lastRequestRef = useRef<string>('');
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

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

    // Safety net for object-identity churn upstream: an unchanged request key
    // means the same narration, so never call the edge function again for it.
    // Without this, a single unstable prop upstream fires a request per render.
    const requestKey = narrationRequestKey(context, refreshCount);
    if (lastRequestRef.current === requestKey) {
      return;
    }
    lastRequestRef.current = requestKey;

    // Key decides, and only the key. A superseded request is rejected because
    // `lastRequestRef` has moved on to the new key; a cleanup in between does
    // not change the key, so an unchanged answer is still accepted.
    const applies = () =>
      shouldApplyNarration(requestKey, lastRequestRef.current, mountedRef.current);

    fetchAssistantExplanation(context, presentation)
      .then((res) => {
        if (!applies()) return;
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
        if (!applies()) return;
        setAsyncState({
          key: insightKey,
          loading: false,
          explanation: deterministic,
          echoedEvidenceIds: presentation.allowedEvidence.map((e) => e.id),
          isFallback: true,
          error: err?.message || 'Error fetching assistant explanation',
        });
      });

    // `insightKey` already embeds refreshCount; listing it explicitly keeps the
    // dependency honest (refresh must be able to re-request the narration).
  }, [topInsight, presentation, context, bypass, insightKey, deterministic, refreshCount]);

  const canRotate = useMemo(
    () => rotationCandidates(params.insights ?? [], topInsight).length > 1,
    [params.insights, topInsight]
  );

  const refresh = useCallback(() => {
    // Only advance rotation when there is somewhere to rotate to; otherwise the
    // index would churn and cause a pointless re-render. refreshCount always
    // bumps, because re-requesting the narrative is still useful.
    if (canRotate) {
      setRotation((prev) =>
        prev.signature === signature
          ? { signature, index: prev.index + 1 }
          : { signature, index: 1 }
      );
    }
    setRefreshCount((c) => c + 1);
  }, [canRotate, signature]);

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
        narrationError: null,
        canRotate: false,
        refresh,
        triggerAction,
      };
    }

    if (bypass || !context) {
      return {
        insight: topInsight,
        presentation,
        explanation: withGreeting(deterministic),
        echoedEvidenceIds: presentation.allowedEvidence.map((e) => e.id),
        isLoading: false,
        loading: false,
        isFallback: true,
        narrationError: null,
        canRotate,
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
      explanation: withGreeting(explanation),
      echoedEvidenceIds,
      isLoading,
      loading: isLoading,
      isFallback,
      narrationError: isCurrentKey ? classifyNarrationError(asyncState.error) : null,
      canRotate,
      refresh,
      triggerAction,
    };
  }, [topInsight, presentation, bypass, context, deterministic, asyncState, insightKey, refresh, triggerAction, withGreeting, canRotate]);
}

export const useFinoraAssistant = useFinancialAssistant;
