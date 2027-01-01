import { useEffect, useMemo, useRef, useState } from 'react';
import { INITIAL_TRANSACTIONS } from '../models/mockData';
import { FinancialRole, Tx } from '../models/types';
import {
  AtomicCreateTxResult,
  AtomicDeleteTxResult,
  transactionService,
} from '../services/db/transactionService';
import { resolveEffectiveRole } from '../services/financialCalculationEngine';
import { readCache, writeCache } from '../services/db/cache';
import {
  formatToDisplay,
  getCurrentPeriodKey,
  getPeriodKeyFromDate,
} from '../utils/date';

export function withTransactionRole(
  tx: Tx,
  role: FinancialRole,
  goalId?: string | null
): Tx {
  return {
    ...tx,
    financial_role_override: role,
    resolved_financial_role: role,
    goal_id: goalId !== undefined ? goalId : tx.goal_id,
  };
}

export function resolveRoleMutationOutcome(
  confirmed: Tx,
  role: FinancialRole,
  succeeded: boolean,
  isLatest: boolean,
  goalId?: string | null
): { confirmed: Tx; rollback?: Tx; clear: boolean } {
  if (succeeded) {
    return { confirmed: withTransactionRole(confirmed, role, goalId), clear: isLatest };
  }
  return { confirmed, rollback: isLatest ? confirmed : undefined, clear: isLatest };
}

export function enqueueRoleOverrideWrite(
  tails: Map<string | number, Promise<void>>,
  txId: string | number,
  write: () => Promise<boolean>
): Promise<boolean> {
  const previous = tails.get(txId);
  const run = async () => {
    try {
      return await write();
    } catch {
      return false;
    }
  };

  let currentTail: Promise<void>;
  const next = previous ? previous.then(run, run) : run();
  const settled = next.finally(() => {
    if (tails.get(txId) === currentTail) {
      tails.delete(txId);
    }
  });

  currentTail = settled.then(
    () => undefined,
    () => undefined
  );
  tails.set(txId, currentTail);
  return settled;
}

export function useTransactions(
  userId?: string | number,
  /** Accounts already loaded for this user; used to resolve account_id -> UUID. */
  knownAccounts: readonly { account_id: number | string }[] = []
) {
  const [transactions, setTransactions] = useState<Tx[]>(INITIAL_TRANSACTIONS);
  const transactionGeneration = useRef(0);
  const roleMutationVersions = useRef(new Map<string | number, number>());
  const roleMutationConfirmed = useRef(new Map<string | number, Tx>());
  const roleMutationTails = useRef(new Map<string | number, Promise<void>>());
  const [query, setQuery] = useState('');
  const [activeCat, setActiveCat] = useState('Semua');

  const activePeriod = useMemo(() => getCurrentPeriodKey(), []);

  // Sync from Supabase when userId changes, and reset cleanly on logout/switch
  useEffect(() => {
    let isMounted = true;
    const timer = setTimeout(() => {
      setTransactions(INITIAL_TRANSACTIONS);
      setQuery('');
      setActiveCat('Semua');
    }, 0);

    if (!userId || typeof userId !== 'string' || !userId.includes('-')) {
      return () => {
        clearTimeout(timer);
        isMounted = false;
      };
    }

    async function loadTransactions() {
      const fetchGeneration = transactionGeneration.current;
      // Cache and network start together: awaiting the cache first would add its
      // read time to the request instead of hiding behind it.
      const cachePromise = readCache<Tx[]>(`transactions:${userId}`);
      const remotePromise = transactionService.fetchTransactions(userId as string);

      const cached = await cachePromise;
      if (isMounted && cached && cached.length > 0 && transactionGeneration.current === fetchGeneration) {
        setTransactions(cached);
      }

      const remote = await remotePromise;
      if (isMounted && remote !== null && transactionGeneration.current === fetchGeneration) {
        setTransactions(remote);
        void writeCache(`transactions:${userId}`, remote);
      }
    }
    void loadTransactions();

    return () => {
      clearTimeout(timer);
      isMounted = false;
    };
  }, [userId]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim();
    return transactions.filter((tx) => {
      const matchCat =
        activeCat === 'Semua'
          ? true
          : activeCat === 'Perlu Klasifikasi'
          ? !tx.income && resolveEffectiveRole(tx, tx.category_financial_role).role === 'unknown'
          : tx.cat === activeCat;
      const matchQ =
        !q ||
        tx.name.toLowerCase().includes(q) ||
        tx.cat.toLowerCase().includes(q) ||
        (tx.merchant && tx.merchant.toLowerCase().includes(q));
      return matchCat && matchQ;
    });
  }, [transactions, query, activeCat]);

  const monthlyTransactions = useMemo(
    () => transactions.filter((t) => getPeriodKeyFromDate(t.date) === activePeriod),
    [transactions, activePeriod]
  );

  // Active month cashflow ("Arus Kas Bulan Ini" on HomeScreen)
  const totalIn = useMemo(
    () => monthlyTransactions.filter((t) => t.income).reduce((s, t) => s + t.amount, 0),
    [monthlyTransactions]
  );

  const totalConsumptionOut = useMemo(
    () =>
      monthlyTransactions
        .filter((t) => !t.income && t.cat !== 'Transfer')
        .reduce((s, t) => s + t.amount, 0),
    [monthlyTransactions]
  );

  const filteredIn = useMemo(
    () => filtered.filter((t) => t.income).reduce((s, t) => s + t.amount, 0),
    [filtered]
  );

  const filteredOut = useMemo(
    () => filtered.filter((t) => !t.income).reduce((s, t) => s + t.amount, 0),
    [filtered]
  );

  const recentTransactions = useMemo(() => transactions.slice(0, 4), [transactions]);

  const addTransaction = async (newTx: Tx): Promise<AtomicCreateTxResult> => {
    const tempId = newTx.id;
    const localTx: Tx = {
      ...newTx,
      date: formatToDisplay(newTx.date),
    };

    setTransactions((prev) => [localTx, ...prev]);

    if (userId && typeof userId === 'string' && userId.includes('-')) {
      const res = await transactionService.createTransactionAtomic(
        userId,
        newTx,
        knownAccounts
      );
      if (res.transactionId) {
        setTransactions((prev) =>
          prev.map((item) =>
            item.id === tempId ? { ...item, id: res.transactionId as string } : item
          )
        );
      }
      return res;
    }

    return {
      transactionId: null,
      accountId: null,
      newBalance: null,
      usedAtomicRpc: false,
    };
  };

  const removeTransaction = async (txId: string | number): Promise<AtomicDeleteTxResult> => {
    let removed: Tx | undefined;
    setTransactions((prev) => {
      removed = prev.find((item) => item.id === txId);
      return prev.filter((item) => item.id !== txId);
    });

    if (userId && typeof userId === 'string' && userId.includes('-')) {
      const res = await transactionService.deleteTransactionAtomic(txId);
      // Optimistic removal must not survive a rejected delete: put the row back
      // where it was, in the same render pass, so the UI never lies.
      if (!res.deleted && removed) {
        const restore = removed;
        setTransactions((prev) =>
          prev.some((item) => item.id === restore.id) ? prev : [restore, ...prev]
        );
      }
      return res;
    }

    return { deleted: true, accountId: null, newBalance: null };
  };

  const updateTransactionRole = async (
    txId: string | number,
    role: FinancialRole,
    goalId?: string | null
  ): Promise<boolean> => {
    const version = (roleMutationVersions.current.get(txId) ?? 0) + 1;
    transactionGeneration.current += 1;
    roleMutationVersions.current.set(txId, version);

    setTransactions((prev) => {
      const current = prev.find((item) => item.id === txId);
      if (current && !roleMutationConfirmed.current.has(txId)) {
        roleMutationConfirmed.current.set(txId, current);
      }
      return prev.map((item) =>
        item.id === txId ? withTransactionRole(item, role, goalId) : item
      );
    });

    if (!userId || typeof userId !== 'string' || !userId.includes('-')) {
      if (roleMutationVersions.current.get(txId) === version) {
        roleMutationConfirmed.current.delete(txId);
      }
      return true;
    }

    const succeeded = await enqueueRoleOverrideWrite(
      roleMutationTails.current,
      txId,
      () => transactionService.updateRoleOverride(txId, role, goalId)
    );

    const confirmed = roleMutationConfirmed.current.get(txId);
    if (!confirmed) return false;

    const outcome = resolveRoleMutationOutcome(
      confirmed,
      role,
      succeeded,
      roleMutationVersions.current.get(txId) === version,
      goalId
    );
    roleMutationConfirmed.current.set(txId, outcome.confirmed);
    if (outcome.rollback) {
      setTransactions((prev) => prev.map((item) => (item.id === txId ? outcome.rollback! : item)));
    }
    if (outcome.clear) {
      if (succeeded) transactionGeneration.current += 1;
      roleMutationConfirmed.current.delete(txId);
    }
    return succeeded;
  };

  return {
    transactions,
    filtered,
    query,
    setQuery,
    activeCat,
    setActiveCat,
    totalIn,
    totalConsumptionOut,
    filteredIn,
    filteredOut,
    recentTransactions,
    addTransaction,
    removeTransaction,
    updateTransactionRole,
  };
}
