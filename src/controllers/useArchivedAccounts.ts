import { useCallback, useEffect, useState } from 'react';
import { isArchivedName } from '../models/accountArchive';
import { readCache, writeCache } from '../services/db/cache';

/**
 * Archived accounts are stored by name, not id: local demo accounts carry
 * numeric ids that change between sessions, while `nama_akun` is what the user
 * actually recognises and what the upsert path already keys on.
 */
const archiveKey = (userId?: string | number) => `archived-accounts:${userId ?? 'local'}`;

/**
 * Archived ("diarsipkan") accounts for one user.
 *
 * ponytail: the archive flag lives in AsyncStorage because adding an `archived`
 * column to `accounts` is a schema change and out of scope here. The ceiling:
 * archiving does not follow the user to another device, and clearing app data
 * un-archives everything (the accounts themselves are untouched either way).
 * Upgrade path: once a nullable boolean column exists on `accounts`, swap the
 * read/write pair below for it behind the same hook — no screen changes, and
 * `accounts.tipe`/`saldo` stay exactly as they are.
 */
export function useArchivedAccounts(userId?: string | number) {
  const [archivedNames, setArchivedNames] = useState<string[]>([]);
  const [loadedKey, setLoadedKey] = useState<string>();

  useEffect(() => {
    let isMounted = true;

    readCache<string[]>(archiveKey(userId)).then((cached) => {
      if (!isMounted) return;
      setArchivedNames(Array.isArray(cached) ? cached.filter((n) => typeof n === 'string') : []);
      setLoadedKey(archiveKey(userId));
    });

    return () => {
      isMounted = false;
    };
  }, [userId]);

  const isArchived = useCallback(
    (namaAkun: string) => isArchivedName(archivedNames, namaAkun),
    [archivedNames]
  );

  const archive = useCallback(
    (namaAkun: string) => {
      setArchivedNames((prev) => {
        if (isArchivedName(prev, namaAkun)) return prev;
        const next = [...prev, namaAkun.trim()];
        void writeCache(archiveKey(userId), next);
        return next;
      });
    },
    [userId]
  );

  const restore = useCallback(
    (namaAkun: string) => {
      setArchivedNames((prev) => {
        const next = prev.filter((n) => !isArchivedName([n], namaAkun));
        void writeCache(archiveKey(userId), next);
        return next;
      });
    },
    [userId]
  );

  return { isReady: loadedKey === archiveKey(userId), isArchived, archive, restore };
}
