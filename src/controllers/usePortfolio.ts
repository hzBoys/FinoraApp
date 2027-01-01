import { useCallback, useEffect, useMemo, useState } from 'react';
import { Account, AccountType } from '../models/types';
import {
  calculatePillars,
  calculateTotalPortfolio,
  upsertAccountBalance,
} from './services/autoPortfolioService';
import { accountService } from '../services/db/accountService';
import { readCache, writeCache } from '../services/db/cache';
import { activeAccounts } from '../models/accountArchive';
import { renderableAccounts } from '../models/accountSelection';
import { useArchivedAccounts } from './useArchivedAccounts';

const norm = (value: string) => value.trim().toLowerCase();

export function usePortfolio(userId?: string | number) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  // True until either the cache or the network has produced real rows. The hero
  // card renders a skeleton instead of a confident "Rp0" while this is true.
  const [isHydrating, setIsHydrating] = useState(true);
  const archiveStore = useArchivedAccounts(userId);

  // Sync from Supabase if userId is provided, and reset cleanly on logout/switch
  useEffect(() => {
    setAccounts([]);

    if (!userId || typeof userId !== 'string' || !userId.includes('-')) {
      setIsHydrating(false);
      return;
    }

    setIsHydrating(true);
    let isMounted = true;
    async function loadAccounts() {
      // Cache and network start together: awaiting the cache first would add its
      // read time to the request instead of hiding behind it.
      const cachePromise = readCache<Account[]>(`accounts:${userId}`);
      const remotePromise = accountService.fetchAccounts(userId as string);

      const cached = await cachePromise;
      if (isMounted && cached !== null) {
        setAccounts(cached);
        setIsHydrating(false);
      }

      const remote = await remotePromise;
      if (!isMounted) return;
      if (remote !== null) {
        setAccounts(remote);
        void writeCache(`accounts:${userId}`, remote);
      }
      setIsHydrating(false);
    }
    loadAccounts();

    return () => {
      isMounted = false;
    };
  }, [userId]);

  // Archived accounts keep their rows (and their transaction history) but stop
  // counting toward the dashboard total and pillar breakdown.
  const liveAccounts = useMemo(
    () => activeAccounts(accounts, archiveStore.isArchived),
    [accounts, archiveStore.isArchived]
  );

  // Archived *brand* accounts only; pillar seed rows are not accounts.
  const archivedCount = useMemo(
    () => renderableAccounts(accounts, archiveStore.isArchived).archived.length,
    [accounts, archiveStore.isArchived]
  );
  const totalBalance = useMemo(() => calculateTotalPortfolio(liveAccounts), [liveAccounts]);
  const pillars = useMemo(() => calculatePillars(liveAccounts), [liveAccounts]);

  const updateBalance = useCallback(async (
    namaAkun: string,
    tipe: AccountType,
    nominalSaldo: number
  ): Promise<Account | null> => {
    const cleanInputName = namaAkun.trim();
    if (!cleanInputName) return null;

    // Preserve canonical casing if an account with the same case-insensitive name already exists
    const existingMatch = accounts.find(
      (a) => a.nama_akun.trim().toLowerCase() === cleanInputName.toLowerCase()
    );
    const canonicalName = existingMatch ? existingMatch.nama_akun : cleanInputName;
    const safeSaldo = Math.max(0, Math.round(nominalSaldo));

    setAccounts((prev) => upsertAccountBalance(prev, canonicalName, tipe, safeSaldo));

    if (userId && typeof userId === 'string' && userId.includes('-')) {
      const remoteAcc = await accountService.upsertAccount(userId, canonicalName, tipe, safeSaldo);
      if (remoteAcc) {
        setAccounts((prev) =>
          prev.map((a) =>
            a.nama_akun.trim().toLowerCase() === canonicalName.toLowerCase() ? remoteAcc : a
          )
        );
        return remoteAcc;
      }
    }

    return null;
  }, [accounts, userId]);

  const syncAccountBalanceLocal = useCallback((accountId: number | string, exactBalance: number) => {
    const todayIso = new Date().toISOString().split('T')[0];
    setAccounts((prev) =>
      prev.map((acc) =>
        acc.account_id === accountId
          ? { ...acc, saldo: Math.max(0, exactBalance), updated_at: todayIso }
          : acc
      )
    );
  }, []);

  const deductAccountBalance = useCallback((
    accountId: number | string,
    amount: number,
    isIncome: boolean,
    skipRemoteSync = false
  ) => {
    const todayIso = new Date().toISOString().split('T')[0];
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.account_id === accountId) {
          const delta = isIncome ? amount : -amount;
          const newBalance = Math.max(0, acc.saldo + delta);

          if (
            !skipRemoteSync &&
            userId &&
            typeof userId === 'string' &&
            userId.includes('-') &&
            typeof accountId === 'string' &&
            accountId.includes('-')
          ) {
            accountService.updateAccountBalance(accountId, newBalance);
          }

          return {
            ...acc,
            saldo: newBalance,
            updated_at: todayIso,
          };
        }
        return acc;
      })
    );
  }, [userId]);

  /**
   * Rename follows the name in place: the account keeps its id, saldo and tipe,
   * so nothing downstream re-links. The remote write reuses upsert (the same
   * name-keyed conflict target), then the stale row is deactivated by setting it
   * to the old name with its existing balance untouched — a local-only demo has
   * no server row, so that branch is skipped entirely.
   */
  const renameAccount = useCallback((
    accountId: number | string,
    nextName: string
  ): { ok: boolean; error?: string } => {
    const clean = nextName.trim();
    const target = accounts.find((a) => a.account_id === accountId);

    if (!target) return { ok: false, error: 'Akun tidak ditemukan.' };
    if (!clean) return { ok: false, error: 'Nama akun wajib diisi.' };
    if (clean.length > 24) return { ok: false, error: 'Nama akun maksimal 24 karakter.' };

    const collision = accounts.some(
      (a) => a.account_id !== accountId && norm(a.nama_akun) === norm(clean)
    );
    if (collision) return { ok: false, error: `Sudah ada akun bernama "${clean}".` };

    const previousName = target.nama_akun;
    const todayIso = new Date().toISOString().split('T')[0];

    // Optimistic: the row updates immediately, and is put back if the write fails.
    setAccounts((prev) =>
      prev.map((a) =>
        a.account_id === accountId ? { ...a, nama_akun: clean, updated_at: todayIso } : a
      )
    );

    if (userId && typeof userId === 'string' && userId.includes('-')) {
      void accountService
        .upsertAccount(userId, clean, target.tipe, target.saldo)
        .then((remoteAcc) => {
          if (!remoteAcc) {
            setAccounts((prev) =>
              prev.map((a) =>
                a.account_id === accountId ? { ...a, nama_akun: previousName } : a
              )
            );
            return;
          }
          setAccounts((prev) =>
            prev.map((a) => (a.account_id === accountId ? remoteAcc : a))
          );
        });
    }

    return { ok: true };
  }, [accounts, userId]);

  const archiveAccount = archiveStore.archive;
  const restoreAccount = archiveStore.restore;

  return {
    accounts,
    liveAccounts,
    isHydrating,
    isArchived: archiveStore.isArchived,
    isArchiveReady: archiveStore.isReady,
    archivedCount,
    renameAccount,
    archiveAccount,
    restoreAccount,
    totalBalance,
    pillars,
    updateBalance,
    syncAccountBalanceLocal,
    deductAccountBalance,
  };
}
