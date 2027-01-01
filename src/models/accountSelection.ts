import type { Account } from './types';
import { isAccountUuid } from '../services/db/accountUuid';

const pillarNames = new Set(['bank', 'e-wallet', 'ewallet', 'investasi']);
const normalized = (name: string) => name.trim().toLowerCase();

export function transactionAccounts(
  accounts: readonly Account[],
  userId: Account['user_id'],
  isArchived: (name: string) => boolean,
): Account[] {
  return accounts.filter(account => {
    const name = normalized(account.nama_akun);
    return account.user_id === userId && !!name && !pillarNames.has(name) &&
      !isArchived(account.nama_akun) && (typeof userId !== 'string' || isAccountUuid(account.account_id));
  });
}

export function selectTransactionAccount(
  eligible: readonly Account[], id: Account['account_id'] | null | undefined,
): Account | undefined {
  return eligible.find(account => account.account_id === id);
}

/**
 * Rows whose *name* is just a pillar label are the legacy seed rows, not real
 * accounts. Matched by name only (any casing), regardless of saldo, link or
 * tipe, so a seed row can never leak back as an editable account.
 *
 * Display-only: the rows are still in state and still counted by the dashboard
 * aggregate. Nothing is deleted, renamed, archived or migrated.
 */
export function isPillarNamedAccount(account: Pick<Account, 'nama_akun'> & Partial<Account>): boolean {
  return pillarNames.has(normalized(account.nama_akun));
}

/**
 * What the Profil list renders: pillar-named seed rows dropped, archived rows
 * split out. Display-only — callers keep the full list for aggregates.
 */
export function renderableAccounts<T extends Pick<Account, 'nama_akun'>>(
  accounts: readonly T[],
  isArchived: (namaAkun: string) => boolean
): { active: T[]; archived: T[] } {
  const visible = accounts.filter(account => !isPillarNamedAccount(account));
  return {
    active: visible.filter(a => !isArchived(a.nama_akun)),
    archived: visible.filter(a => isArchived(a.nama_akun)),
  };
}

/**
 * How many *real* accounts the user has connected: pillar-named seed rows and
 * archived rows are not connections. Same name filter as renderableAccounts so
 * the card can never disagree with the Profil list.
 */
export function brandAccountCount(
  accounts: readonly Pick<Account, 'nama_akun'>[],
  isArchived: (namaAkun: string) => boolean
): number {
  return accounts.filter(
    account => !isPillarNamedAccount(account) && !isArchived(account.nama_akun)
  ).length;
}

/** Formal Indonesian count line: "Belum ada akun terhubung", "1 akun terhubung", "N akun terhubung". */
export function accountCountLabel(count: number): string {
  if (count <= 0) return 'Belum ada akun terhubung';
  return `${count} akun terhubung`;
}
