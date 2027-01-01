import { useEffect, useMemo, useState } from 'react';
import { BUDGET_CATS, INITIAL_BUDGET } from '../models/mockData';
import { Budget, Tx } from '../models/types';
import { budgetService } from '../services/db/budgetService';
import { readCache, writeCache } from '../services/db/cache';
import { resolveEffectiveRole } from '../services/financialCalculationEngine';
import { getCurrentPeriodKey, getPeriodKeyFromDate } from '../utils/date';
export type CategoryLimits = Record<string, number>;

const BUDGETED_KEYS = new Set<string>(BUDGET_CATS.map(({ key }) => key));

const DEFAULT_ADVISOR_RATIOS: Record<string, number> = {
  Makan: 0.3,
  Transportasi: 0.15,
  Tagihan: 0.15,
  Belanja: 0.1,
  Hiburan: 0.1,
};

export function buildDefaultAdvisorLimits(total: number): CategoryLimits {
  return {
    Makan: Math.round(total * DEFAULT_ADVISOR_RATIOS.Makan),
    Transportasi: Math.round(total * DEFAULT_ADVISOR_RATIOS.Transportasi),
    Tagihan: Math.round(total * DEFAULT_ADVISOR_RATIOS.Tagihan),
    Belanja: Math.round(total * DEFAULT_ADVISOR_RATIOS.Belanja),
    Hiburan: Math.round(total * DEFAULT_ADVISOR_RATIOS.Hiburan),
  };
}

export function isBudgetConsumptionTx(tx: Tx): boolean {
  if (tx.income) return false;
  if (tx.cat === 'Transfer') return false;

  const role = resolveEffectiveRole(tx, tx.category_financial_role).role;
  if (
    role === 'transfer' ||
    role === 'goal_contribution' ||
    role === 'safety_contribution' ||
    role === 'income'
  ) {
    return false;
  }

  // essential, flexible, debt (backward-compatible Tagihan/debt), and unknown outgoing are eligible
  return true;
}

export type BudgetCalculationResult = {
  categorySpendings: Array<{ key: string; label: string; budget: number; used: number; pct: number; type: string }>;
  budgetedUsed: number;
  unbudgetedUsed: number;
  totalUsed: number;
  totalPct: number;
  totalRemaining: number;
  overbudgetAmount: number;
  unallocated: number;
  nearLimitCategories: Array<{ key: string; label: string; budget: number; used: number; pct: number; type: string }>;
};

export function calculateBudgetSummary(
  monthlyTransactions: Tx[],
  totalAnggaran: number,
  categoryLimits: CategoryLimits = {}
): BudgetCalculationResult {
  const usedByCategory = new Map<string, number>();
  let unbudgetedUsed = 0;
  for (const tx of monthlyTransactions) {
    if (!isBudgetConsumptionTx(tx)) continue;
    if (BUDGETED_KEYS.has(tx.cat)) {
      usedByCategory.set(tx.cat, (usedByCategory.get(tx.cat) ?? 0) + tx.amount);
    } else {
      unbudgetedUsed += tx.amount;
    }
  }

  const categorySpendings = BUDGET_CATS.map((cat) => {
    let catBudget = categoryLimits[cat.key];

    if (catBudget === undefined) {
      const ratio = DEFAULT_ADVISOR_RATIOS[cat.key] ?? 0.1;
      catBudget = totalAnggaran > 0 ? Math.round(totalAnggaran * ratio) : 0;
    }

    const used = usedByCategory.get(cat.key) ?? 0;

    const pct = catBudget > 0 ? Math.round((used / catBudget) * 100) : 0;

    return {
      ...cat,
      budget: catBudget,
      used,
      pct,
    };
  });

  const budgetedUsed = categorySpendings.reduce((sum, c) => sum + c.used, 0);

  const totalUsed = budgetedUsed + unbudgetedUsed;
  const totalPct = totalAnggaran > 0 ? Math.round((totalUsed / totalAnggaran) * 100) : 0;
  const totalRemaining = Math.max(0, totalAnggaran - totalUsed);
  const overbudgetAmount = Math.max(0, totalUsed - totalAnggaran);
  const unallocated = Math.max(
    0,
    totalAnggaran - categorySpendings.reduce((sum, c) => sum + c.budget, 0)
  );

  const nearLimitCategories = categorySpendings.filter((c) => c.budget > 0 && c.pct >= 75);

  return {
    categorySpendings,
    budgetedUsed,
    unbudgetedUsed,
    totalUsed,
    totalPct,
    totalRemaining,
    overbudgetAmount,
    unallocated,
    nearLimitCategories,
  };
}
export function useBudget(transactions: Tx[], userId?: string | number) {
  const [budget, setBudget] = useState<Budget>(INITIAL_BUDGET);
  const [categoryLimits, setCategoryLimits] = useState<CategoryLimits>({});

  const activePeriod = useMemo(() => getCurrentPeriodKey(), []);

  useEffect(() => {
    const isRemoteUser =
      Boolean(userId) && typeof userId === 'string' && String(userId).includes('-');

    setBudget({ ...INITIAL_BUDGET, periode: activePeriod });
    setCategoryLimits({});

    if (!isRemoteUser) return;

    let isMounted = true;
    async function loadBudget() {
      // Cache-first, with the request started before the cache is awaited so the
      // read hides behind the network instead of adding to it.
      const cachePromise = readCache<Budget>(`budget:${userId}:${activePeriod}`);
      const remotePromise = budgetService.fetchBudget(userId as string, activePeriod);

      const cached = await cachePromise;
      if (isMounted && cached) {
        setBudget(cached);
        setCategoryLimits(cached.category_limits ?? {});
      }

      const remote = await remotePromise;
      if (isMounted && remote) {
        setBudget(remote);
        setCategoryLimits(remote.category_limits ?? {});
        void writeCache(`budget:${userId}:${activePeriod}`, remote);
      }
    }
    loadBudget();

    return () => {
      isMounted = false;
    };
  }, [userId, activePeriod]);

  const monthlyTransactions = useMemo(
    () => transactions.filter((t) => getPeriodKeyFromDate(t.date) === activePeriod),
    [transactions, activePeriod]
  );
  const summary = useMemo(
    () => calculateBudgetSummary(monthlyTransactions, budget.total_anggaran, categoryLimits),
    [monthlyTransactions, budget.total_anggaran, categoryLimits]
  );

  const setBudgetLimit = async (total: number, customLimits?: CategoryLimits) => {
    const nextLimits = customLimits ?? buildDefaultAdvisorLimits(total);

    setBudget((prev) => ({
      ...prev,
      periode: activePeriod,
      total_anggaran: total,
      category_limits: nextLimits,
    }));
    setCategoryLimits(nextLimits);

    if (userId && typeof userId === 'string' && userId.includes('-')) {
      const saved = await budgetService.upsertBudget(userId, {
        periode: activePeriod,
        total_anggaran: total,
        persen_kebutuhan: budget.persen_kebutuhan ?? 60,
        persen_gaya_hidup: budget.persen_gaya_hidup ?? 20,
        persen_tabungan: budget.persen_tabungan ?? 20,
        category_limits: nextLimits,
      });
      if (saved) {
        setBudget(saved);
      }
    }
  };

  return {
    budget,
    categoryLimits,
    categorySpendings: summary.categorySpendings,
    budgetedUsed: summary.budgetedUsed,
    unbudgetedUsed: summary.unbudgetedUsed,
    totalUsed: summary.totalUsed,
    totalPct: summary.totalPct,
    totalRemaining: summary.totalRemaining,
    overbudgetAmount: summary.overbudgetAmount,
    unallocated: summary.unallocated,
    nearLimitCategories: summary.nearLimitCategories,
    setBudgetLimit,
  };
}
