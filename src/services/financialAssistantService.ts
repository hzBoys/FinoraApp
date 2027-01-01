import {
  AssistantAiRequest,
  AssistantDataMinContext,
  AssistantPresentation,
} from '../models/financialAssistant';
import {
  getDeterministicFallback,
  shouldBypassAi,
  validateAssistantResponse,
} from './financialAssistantFallback';
import { invokeEdgeFunction } from './edgeFunction';
import { isSupabaseConfigured, supabase } from './supabase';

export { validateAssistantResponse };

/** The card already shows the deterministic text; 8s is the ceiling before we give up on AI wording. */
const TIMEOUT_MS = 8000;

export type AssistantExplanationResult = {
  explanation: string;
  echoedEvidenceIds: string[];
  isFallback: boolean;
  /** Set when the edge call failed — the deterministic text is shown meanwhile. */
  error?: string | null;
};

export async function fetchAssistantExplanation(
  context: AssistantDataMinContext,
  presentation?: AssistantPresentation
): Promise<AssistantExplanationResult> {
  const allowedIds = context.allowedEvidence.map((e) => e.id);
  const fallbackText = getDeterministicFallback(context);

  // Invariant 7: Data readiness blockers bypass AI immediately.
  if (shouldBypassAi(context.insightType) || !isSupabaseConfigured) {
    return {
      explanation: fallbackText,
      echoedEvidenceIds: allowedIds,
      isFallback: true,
      error: null,
    };
  }

  const request: AssistantAiRequest = {
    version: 'p4',
    insight_id: context.insightId,
    context,
  };

  let error: string | null = null;
  try {
    const data = await invokeEdgeFunction(
      () => supabase.functions.invoke('ai-smart-advisor', { body: request }),
      { timeoutMs: TIMEOUT_MS, retryOnTimeout: false }
    );

    const validated = validateAssistantResponse(data, allowedIds, context.insightId);
    if (validated.isValid) {
      return {
        explanation: validated.explanation,
        echoedEvidenceIds: validated.echoedEvidenceIds,
        isFallback: false,
        error: null,
      };
    }
    error = 'Balasan AI tidak lolos validasi.';
  } catch (err: any) {
    error = err?.message || 'Gagal memuat saran AI.';
  }

  // Advisor degrades to the deterministic sentence — never a blank card, never a raw error.
  return {
    explanation: fallbackText,
    echoedEvidenceIds: allowedIds,
    isFallback: true,
    error,
  };
}

export async function generateAssistantExplanation(
  request: AssistantAiRequest,
  context: AssistantDataMinContext
): Promise<string> {
  const targetContext = context ?? request.context;
  const res = await fetchAssistantExplanation(targetContext);
  return res.explanation;
}
