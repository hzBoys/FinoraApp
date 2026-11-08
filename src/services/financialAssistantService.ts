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
import { isSupabaseConfigured, supabase } from './supabase';

export { validateAssistantResponse };

const TIMEOUT_MS = 8000;

export type AssistantExplanationResult = {
  explanation: string;
  echoedEvidenceIds: string[];
  isFallback: boolean;
};

export async function fetchAssistantExplanation(
  context: AssistantDataMinContext,
  presentation?: AssistantPresentation
): Promise<AssistantExplanationResult> {
  const allowedIds = context.allowedEvidence.map((e) => e.id);
  const fallbackText = getDeterministicFallback(context);

  // Invariant 7: Data readiness blockers bypass AI immediately.
  if (shouldBypassAi(context.insightType)) {
    return {
      explanation: fallbackText,
      echoedEvidenceIds: allowedIds,
      isFallback: true,
    };
  }

  if (!isSupabaseConfigured) {
    return {
      explanation: fallbackText,
      echoedEvidenceIds: allowedIds,
      isFallback: true,
    };
  }

  const request: AssistantAiRequest = {
    version: 'p4',
    insight_id: context.insightId,
    context,
  };

  try {
    const invokePromise = supabase.functions.invoke('ai-smart-advisor', {
      body: request,
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      const timer: any = setTimeout(() => {
        reject(new Error(`Assistant request timed out after ${TIMEOUT_MS}ms`));
      }, TIMEOUT_MS);
      if (timer && typeof timer.unref === 'function') {
        timer.unref();
      }
    });

    const response = (await Promise.race([
      invokePromise,
      timeoutPromise,
    ])) as { data: any; error: any };

    if (response.error || !response.data) {
      return {
        explanation: fallbackText,
        echoedEvidenceIds: allowedIds,
        isFallback: true,
      };
    }

    const validated = validateAssistantResponse(
      response.data,
      allowedIds,
      context.insightId
    );
    if (!validated.isValid) {
      return {
        explanation: fallbackText,
        echoedEvidenceIds: allowedIds,
        isFallback: true,
      };
    }

    return {
      explanation: validated.explanation,
      echoedEvidenceIds: validated.echoedEvidenceIds,
      isFallback: false,
    };
  } catch {
    return {
      explanation: fallbackText,
      echoedEvidenceIds: allowedIds,
      isFallback: true,
    };
  }
}

export async function generateAssistantExplanation(
  request: AssistantAiRequest,
  context: AssistantDataMinContext
): Promise<string> {
  const targetContext = context ?? request.context;
  const res = await fetchAssistantExplanation(targetContext);
  return res.explanation;
}
