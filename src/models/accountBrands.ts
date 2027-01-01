import type { Account, AccountType } from './types';

/**
 * Account brands ("merk") are the identity a user picks: BCA, GoPay, Bibit.
 * A brand carries a *suggested* pillar only — the pillar actually stored on the
 * account is whatever the user confirms, so the dashboard breakdown still reads
 * from `accounts.tipe` and nothing downstream changes.
 */
export type AccountBrand = {
  name: string;
  tipe: AccountType;
  /** false = built-in preset: cannot be renamed or deleted. */
  custom: boolean;
};

export const BRAND_PILLARS: { key: AccountType; label: string }[] = [
  { key: 'bank', label: 'Bank' },
  { key: 'ewallet', label: 'E-Wallet' },
  { key: 'investasi', label: 'Investasi' },
];

export function pillarLabel(tipe: AccountType): string {
  return BRAND_PILLARS.find((p) => p.key === tipe)?.label ?? 'Bank';
}

// Presets stay removable=false on purpose: they are the baseline every user
// recognises, and the UI must never offer to delete them.
export const PRESET_BRANDS: AccountBrand[] = [
  { name: 'BCA', tipe: 'bank', custom: false },
  { name: 'Mandiri', tipe: 'bank', custom: false },
  { name: 'BRI', tipe: 'bank', custom: false },
  { name: 'BNI', tipe: 'bank', custom: false },
  { name: 'CIMB', tipe: 'bank', custom: false },
  { name: 'BTN', tipe: 'bank', custom: false },
  { name: 'GoPay', tipe: 'ewallet', custom: false },
  { name: 'OVO', tipe: 'ewallet', custom: false },
  { name: 'DANA', tipe: 'ewallet', custom: false },
  { name: 'ShopeePay', tipe: 'ewallet', custom: false },
  { name: 'LinkAja', tipe: 'ewallet', custom: false },
  { name: 'Bibit', tipe: 'investasi', custom: false },
  { name: 'Ajaib', tipe: 'investasi', custom: false },
  { name: 'Bareksa', tipe: 'investasi', custom: false },
];

const norm = (value: string) => value.trim().toLowerCase();

/** New name for an account is unknown to the brand list — default to bank. */
export const DEFAULT_SUGGESTED_PILLAR: AccountType = 'bank';

/**
 * Best-effort pillar for a brand name. Exact (case-insensitive) match wins, then
 * a containment match so "BCA Mobile" still lands on BCA's pillar. Pure
 * suggestion: the caller shows it as "saran" and the user can override it.
 */
export function suggestPillar(
  name: string,
  brands: readonly AccountBrand[] = PRESET_BRANDS
): AccountType {
  const target = norm(name);
  if (!target) return DEFAULT_SUGGESTED_PILLAR;

  const exact = brands.find((b) => norm(b.name) === target);
  if (exact) return exact.tipe;

  const partial = brands.find(
    (b) => b.name.length > 2 && target.includes(norm(b.name))
  );
  return partial ? partial.tipe : DEFAULT_SUGGESTED_PILLAR;
}

/**
 * Full brand list for the picker in pillar order. Presets are always included
 * (they are the baseline), custom brands are appended within their pillar.
 */
export function groupBrands(
  customBrands: readonly AccountBrand[] = []
): { tipe: AccountType; label: string; brands: AccountBrand[] }[] {
  const all = [...PRESET_BRANDS, ...customBrands.filter((b) => b.custom)];
  return BRAND_PILLARS.map((pillar) => ({
    tipe: pillar.key,
    label: pillar.label,
    brands: all.filter((b) => b.tipe === pillar.key),
  })).filter((group) => group.brands.length > 0);
}

/** A mutation result carries the next list, so callers never re-derive it. */
export type BrandMutation = {
  ok: boolean;
  brands: AccountBrand[];
  error?: string;
  /** The name the list now holds for this brand (rename may fix casing). */
  name?: string;
};

export function addBrand(
  customBrands: readonly AccountBrand[],
  rawName: string,
  tipe: AccountType
): BrandMutation {
  const name = rawName.trim();
  const brands = [...customBrands];

  if (!name) {
    return { ok: false, brands, error: 'Nama merk wajib diisi.' };
  }
  if (name.length > 24) {
    return { ok: false, brands, error: 'Nama merk maksimal 24 karakter.' };
  }

  const taken = [...PRESET_BRANDS, ...customBrands].some((b) => norm(b.name) === norm(name));
  if (taken) {
    return { ok: false, brands, error: `Merk "${name}" sudah ada di daftar.` };
  }

  return { ok: true, brands: [...brands, { name, tipe, custom: true }], name };
}

export function renameBrand(
  customBrands: readonly AccountBrand[],
  currentName: string,
  rawNextName: string
): BrandMutation {
  const brands = [...customBrands];
  const next = rawNextName.trim();
  const target = brands.find((b) => norm(b.name) === norm(currentName));

  if (!target) {
    return { ok: false, brands, error: 'Merk bawaan tidak dapat diubah namanya.' };
  }
  if (!next) {
    return { ok: false, brands, error: 'Nama merk wajib diisi.' };
  }
  if (next.length > 24) {
    return { ok: false, brands, error: 'Nama merk maksimal 24 karakter.' };
  }

  // Colliding with any other brand (preset or custom) would make two chips
  // indistinguishable and break the name lookup that drives suggestions.
  const collides = [...PRESET_BRANDS, ...customBrands].some(
    (b) => norm(b.name) === norm(next) && norm(b.name) !== norm(currentName)
  );
  if (collides) {
    return { ok: false, brands, error: `Merk "${next}" sudah ada di daftar.` };
  }

  return {
    ok: true,
    brands: brands.map((b) =>
      norm(b.name) === norm(currentName) ? { ...b, name: next } : b
    ),
    name: next,
  };
}

/**
 * Deleting a custom brand is only allowed while no active account carries the
 * name — otherwise the account row would point at a brand that no longer exists.
 */
export function removeBrand(
  customBrands: readonly AccountBrand[],
  name: string,
  accounts: readonly Pick<Account, 'nama_akun'>[]
): BrandMutation {
  const brands = [...customBrands];
  const target = brands.find((b) => norm(b.name) === norm(name));

  if (!target) {
    return { ok: false, brands, error: 'Merk bawaan tidak dapat dihapus.' };
  }

  const usedBy = accounts.find((a) => norm(a.nama_akun) === norm(name));
  if (usedBy) {
    return {
      ok: false,
      brands,
      error: `Merk "${target.name}" dipakai akun aktif. Hapus atau ganti nama akunnya lebih dulu.`,
    };
  }

  return { ok: true, brands: brands.filter((b) => norm(b.name) !== norm(name)) };
}
