import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AccountBrand,
  PRESET_BRANDS,
  addBrand,
  groupBrands,
  removeBrand,
  renameBrand,
} from '../models/accountBrands';
import type { Account, AccountType } from '../models/types';
import { readCache, writeCache } from '../services/db/cache';

const brandKey = (userId?: string | number) => `account-brands:${userId ?? 'local'}`;

/**
 * Custom account brands for one user.
 *
 * ponytail: brands live in AsyncStorage, not the database, because adding a
 * `custom_account_brands` table is a schema change and out of scope here. The
 * ceiling: brands do not follow the user to another device and are lost if the
 * app data is cleared. Upgrade path: replace the read/write pair below with a
 * `custom_account_brands` table (user_id, nama, tipe) behind the same hook, so
 * no screen changes.
 */
export function useAccountBrands(userId?: string | number) {
  const [customBrands, setCustomBrands] = useState<AccountBrand[]>([]);

  useEffect(() => {
    let isMounted = true;

    // Empty until the stored list resolves, which is correct: presets already
    // render, so the picker is usable on the first frame.
    readCache<AccountBrand[]>(brandKey(userId)).then((cached) => {
      if (!isMounted) return;
      // Presets are never persisted; only custom brands are stored.
      setCustomBrands(Array.isArray(cached) ? cached.filter((b) => b.custom) : []);
    });

    return () => {
      isMounted = false;
    };
  }, [userId]);

  const persist = useCallback(
    (next: AccountBrand[]) => {
      setCustomBrands(next);
      void writeCache(brandKey(userId), next);
    },
    [userId]
  );

  const groups = useMemo(() => groupBrands(customBrands), [customBrands]);

  const brands = useMemo(
    () => [...PRESET_BRANDS, ...customBrands],
    [customBrands]
  );

  /** Returns the mutation result so the caller can show the exact error. */
  const add = useCallback(
    (name: string, tipe: AccountType) => {
      const result = addBrand(customBrands, name, tipe);
      if (result.ok) persist(result.brands);
      return result;
    },
    [customBrands, persist]
  );

  const rename = useCallback(
    (currentName: string, nextName: string) => {
      const result = renameBrand(customBrands, currentName, nextName);
      if (result.ok) persist(result.brands);
      return result;
    },
    [customBrands, persist]
  );

  /**
   * `accounts` is passed in rather than held here: the refusal rule depends on
   * live portfolio data, which this hook must not duplicate.
   */
  const remove = useCallback(
    (name: string, accounts: readonly Pick<Account, 'nama_akun'>[]) => {
      const result = removeBrand(customBrands, name, accounts);
      if (result.ok) persist(result.brands);
      return result;
    },
    [customBrands, persist]
  );

  return { brands, customBrands, groups, add, rename, remove };
}
