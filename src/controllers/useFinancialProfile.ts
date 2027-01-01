/**
 * useFinancialProfile (P0.1)
 *
 * Controller hook for Financial Profile state management.
 * Loads from Supabase, exposes upsert, tracks loading state.
 * Follows AuthContext pattern — does NOT use useUserProfile (dead code).
 */

import { useCallback, useEffect, useState } from 'react';
import { FinancialProfile } from '../models/financialIntelligence';
import {
  financialProfileService,
} from '../services/db/financialProfileService';
import { readCache, writeCache } from '../services/db/cache';

export type UseFinancialProfileReturn = {
  /** null = not yet loaded or user has no profile yet */
  profile: FinancialProfile | null;
  isLoading: boolean;
  /** Save partial updates. Returns updated profile or null on failure. */
  saveProfile: (
    updates: Partial<Omit<FinancialProfile, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
  ) => Promise<FinancialProfile | null>;
  /** Reload from Supabase */
  reload: () => Promise<void>;
  /** True if step 1 (income) is complete */
  hasIncomeData: boolean;
  /** True if step 2 (expenses + emergency fund + debt + safety) is complete */
  hasSafetyData: boolean;
  /** True if step 3 (goal) is complete */
  hasGoalData: boolean;
  /** True if minimum data for calculation engine is available */
  hasMinimumForCalculation: boolean;
  /** True if profile meets all prerequisites for ready Safe-to-Spend */
  isCompleteForSafeToSpend: boolean;
};

export function useFinancialProfile(userId?: string | number): UseFinancialProfileReturn {
  const [profile, setProfile] = useState<FinancialProfile | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // userId must be a Supabase UUID string
  const resolvedUserId =
    typeof userId === 'string' && userId.includes('-') ? userId : null;

  const load = useCallback(async () => {
    if (!resolvedUserId) {
      setProfile(null);
      return;
    }
    // Cache-first: last known profile renders immediately, then refreshes. The
    // request starts before the cache is awaited so the read hides behind it.
    const cachePromise = readCache<FinancialProfile>(`profile:${resolvedUserId}`);
    const fetchPromise = financialProfileService.fetchProfile(resolvedUserId);

    const cached = await cachePromise;
    if (cached) setProfile(cached);

    setIsLoading(true);
    try {
      const fetched = await fetchPromise;
      setProfile(fetched);
      if (fetched) void writeCache(`profile:${resolvedUserId}`, fetched);
    } finally {
      setIsLoading(false);
    }
  }, [resolvedUserId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const saveProfile = useCallback(
    async (
      updates: Partial<Omit<FinancialProfile, 'id' | 'user_id' | 'created_at' | 'updated_at'>>
    ): Promise<FinancialProfile | null> => {
      if (!resolvedUserId) return null;

      // Compute profile_step_completed from merged state
      const merged = { ...(profile ?? {}), ...updates };
      const stepCompleted = financialProfileService.computeStepCompleted(merged);
      const updatesWithStep = { ...updates, profile_step_completed: stepCompleted };

      // Optimistic: the next step renders immediately; a server rejection throws
      // (the modal keeps its own error UI) and rolls the profile back.
      const previous = profile;
      const nowIso = new Date().toISOString();
      setProfile({
        ...(previous ?? ({} as FinancialProfile)),
        ...updatesWithStep,
        created_at: previous?.created_at ?? nowIso,
        updated_at: nowIso,
      } as FinancialProfile);

      try {
        const updated = await financialProfileService.upsertProfile(
          resolvedUserId,
          updatesWithStep
        );
        if (!updated) {
          setProfile(previous);
          return null;
        }
        setProfile(updated);
        return updated;
      } catch (err) {
        setProfile(previous);
        throw err;
      }
    },
    [resolvedUserId, profile]
  );

  const hasIncomeData =
    profile !== null &&
    profile.monthly_income !== null &&
    profile.monthly_income > 0;

  const hasSafetyData =
    profile !== null &&
    profile.monthly_essential_expenses !== null &&
    profile.monthly_essential_expenses > 0 &&
    profile.emergency_fund !== null &&
    profile.monthly_debt_payments !== null &&
    profile.monthly_safety_allocation !== null;

  const hasGoalData =
    profile !== null &&
    profile.goal_state !== 'unanswered' &&
    (profile.goal_state === 'no_goal' ||
      (Boolean(profile.primary_goal && profile.primary_goal.trim().length > 0) &&
        profile.goal_monthly_allocation !== null));

  const hasMinimumForCalculation = hasIncomeData;

  const isCompleteForSafeToSpend =
    hasIncomeData &&
    hasSafetyData &&
    hasGoalData &&
    profile?.income_stability !== 'fluktuatif';

  return {
    profile,
    isLoading,
    saveProfile,
    reload: load,
    hasIncomeData,
    hasSafetyData,
    hasGoalData,
    hasMinimumForCalculation,
    isCompleteForSafeToSpend,
  };
}
