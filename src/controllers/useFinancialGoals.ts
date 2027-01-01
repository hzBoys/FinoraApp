import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FinancialGoal,
  GoalInput,
  GoalLifecycleStatus,
  GoalWithProjection,
  GoalsSummary,
} from '../models/financialGoals';
import { FinancialProfile } from '../models/financialIntelligence';
import { Tx } from '../models/types';
import { goalService } from '../services/db/goalService';
import { readCache, writeCache } from '../services/db/cache';
import {
  calcGoalProgress,
  calcGoalProjection,
  calcGoalsSummary,
} from '../services/financialCalculationEngine';

export type UseFinancialGoalsReturn = {
  goals: FinancialGoal[];
  goalsWithProjections: GoalWithProjection[];
  goalsSummary: GoalsSummary;
  isLoading: boolean;
  createGoal: (input: GoalInput) => Promise<FinancialGoal | null>;
  updateGoal: (goalId: string, updates: Partial<GoalInput>) => Promise<boolean>;
  deleteGoal: (goalId: string) => Promise<boolean>;
  updateGoalStatus: (goalId: string, status: GoalLifecycleStatus) => Promise<boolean>;
  refreshGoals: () => Promise<void>;
};

export function useFinancialGoals(
  userId?: string | number,
  transactions: Tx[] = [],
  legacyProfile?: FinancialProfile | null
): UseFinancialGoalsReturn {
  const [goals, setGoals] = useState<FinancialGoal[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const resolvedUserId =
    typeof userId === 'string' && userId.includes('-') ? userId : null;

  const loadGoals = useCallback(async () => {
    if (!resolvedUserId) {
      return;
    }
    // Cache-first: last known goals render immediately, network result replaces them.
    // The fetch starts first so the cache read hides behind it rather than adding to it.
    const cachePromise = readCache<FinancialGoal[]>(`goals:${resolvedUserId}`);
    const fetchPromise = goalService.fetchGoals(resolvedUserId);

    const cached = await cachePromise;
    if (cached && cached.length > 0) setGoals(cached);

    setIsLoading(true);
    try {
      const fetched = await fetchPromise;
      setGoals(fetched);
      void writeCache(`goals:${resolvedUserId}`, fetched);
    } finally {
      setIsLoading(false);
    }
  }, [resolvedUserId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadGoals();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadGoals]);

  const createGoal = useCallback(
    async (input: GoalInput): Promise<FinancialGoal | null> => {
      const nowIso = new Date().toISOString();
      const optimistic: FinancialGoal = {
        id: `goal-tmp-${Date.now()}`,
        user_id: resolvedUserId ?? String(userId || 'demo-user'),
        ...input,
        created_at: nowIso,
        updated_at: nowIso,
      };

      // Optimistic: the row appears immediately, the temp id is swapped for the
      // server id when it lands, and a failure removes it and reloads.
      setGoals((prev) => [optimistic, ...prev]);

      if (!resolvedUserId) {
        return optimistic;
      }

      const created = await goalService.createGoal(resolvedUserId, input);
      if (!created) {
        setGoals((prev) => prev.filter((g) => g.id !== optimistic.id));
        void loadGoals();
        return null;
      }

      setGoals((prev) => prev.map((g) => (g.id === optimistic.id ? created : g)));
      return created;
    },
    [resolvedUserId, userId, loadGoals]
  );

  const updateGoal = useCallback(
    async (goalId: string, updates: Partial<GoalInput>): Promise<boolean> => {
      // Optimistic update
      setGoals((prev) =>
        prev.map((g) => (g.id === goalId ? { ...g, ...updates, updated_at: new Date().toISOString() } : g))
      );

      if (!resolvedUserId) {
        return true;
      }

      const ok = await goalService.updateGoal(resolvedUserId, goalId, updates);
      if (!ok) {
        void loadGoals();
      }
      return ok;
    },
    [resolvedUserId, loadGoals]
  );

  const deleteGoal = useCallback(
    async (goalId: string): Promise<boolean> => {
      // Optimistic delete
      setGoals((prev) => prev.filter((g) => g.id !== goalId));

      if (!resolvedUserId) {
        return true;
      }

      const ok = await goalService.deleteGoal(resolvedUserId, goalId);
      if (!ok) {
        void loadGoals();
      }
      return ok;
    },
    [resolvedUserId, loadGoals]
  );

  const updateGoalStatus = useCallback(
    async (goalId: string, status: GoalLifecycleStatus): Promise<boolean> => {
      return updateGoal(goalId, { status });
    },
    [updateGoal]
  );

  const goalsWithProjections = useMemo<GoalWithProjection[]>(() => {
    const now = new Date();
    return goals.map((goal) => {
      const current_progress = calcGoalProgress(goal, transactions);
      const projection = calcGoalProjection(goal, current_progress, now);
      const attributed_transaction_count = transactions.filter(
        (t) => t.goal_id === goal.id && !t.income
      ).length;

      return {
        ...goal,
        current_progress,
        remaining_target: projection.remainingTarget,
        progress_percentage: projection.progressPercentage,
        projected_months: projection.projectedMonths,
        projected_completion_date: projection.projectedCompletionDate,
        months_until_deadline: projection.monthsUntilDeadline,
        deadline_status: projection.deadlineStatus,
        attributed_transaction_count,
        is_target_met: projection.isTargetMet,
      };
    });
  }, [goals, transactions]);

  const goalsSummary = useMemo<GoalsSummary>(() => {
    return calcGoalsSummary(goals, legacyProfile);
  }, [goals, legacyProfile]);

  return {
    goals,
    goalsWithProjections,
    goalsSummary,
    isLoading,
    createGoal,
    updateGoal,
    deleteGoal,
    updateGoalStatus,
    refreshGoals: loadGoals,
  };
}
