import type { Account } from './types';

/**
 * Archive rules, kept pure and dependency-free so they are testable without
 * React Native. Archived accounts are stored by name (see useArchivedAccounts).
 */
const norm = (value: string) => value.trim().toLowerCase();

export type ArchivePredicate = (namaAkun: string) => boolean;

/** Accounts that count toward the dashboard total and appear in pickers. */
export function activeAccounts<T extends Pick<Account, 'nama_akun'>>(
  accounts: readonly T[],
  isArchived: ArchivePredicate
): T[] {
  return accounts.filter((a) => !isArchived(a.nama_akun));
}

export function archivedAccounts<T extends Pick<Account, 'nama_akun'>>(
  accounts: readonly T[],
  isArchived: ArchivePredicate
): T[] {
  return accounts.filter((a) => isArchived(a.nama_akun));
}

export function isArchivedName(names: readonly string[], namaAkun: string): boolean {
  return names.some((n) => norm(n) === norm(namaAkun));
}
