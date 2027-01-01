/**
 * Self-check for the account-brand rules.
 *   node --test src/models/accountBrands.test.mjs
 * Covers: pillar suggestion for a known and an unknown name, refusal to delete
 * a brand an account still uses, and rename.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeAccounts,
  archivedAccounts,
  isArchivedName,
} from './accountArchive.ts';
import {
  DEFAULT_SUGGESTED_PILLAR,
  PRESET_BRANDS,
  addBrand,
  groupBrands,
  removeBrand,
  renameBrand,
  suggestPillar,
} from './accountBrands.ts';

const custom = (name, tipe = 'bank') => ({ name, tipe, custom: true });

test('suggests the preset pillar for a known brand', () => {
  assert.equal(suggestPillar('GoPay'), 'ewallet');
  assert.equal(suggestPillar('bibit'), 'investasi');
  assert.equal(suggestPillar('  BCA  '), 'bank');
});

test('matches a known brand embedded in a longer name', () => {
  assert.equal(suggestPillar('BCA Mobile'), 'bank');
  assert.equal(suggestPillar('OVO Bisnis'), 'ewallet');
});

test('falls back to bank for an unknown name', () => {
  assert.equal(DEFAULT_SUGGESTED_PILLAR, 'bank');
  assert.equal(suggestPillar('Bank Jago'), 'bank');
  assert.equal(suggestPillar('SeaBank'), 'bank');
  assert.equal(suggestPillar(''), 'bank');
});

test('user can override the suggestion: a custom brand keeps its chosen pillar', () => {
  // "Jago" is suggested as bank, but the stored brand carries whatever was picked.
  const result = addBrand([], 'Jago', 'ewallet');
  assert.equal(result.ok, true);
  assert.equal(result.brands[0].tipe, 'ewallet');
  assert.equal(suggestPillar('Jago'), 'bank', 'suggestion itself is unchanged');
});

test('adding rejects empty, over-long and duplicate names', () => {
  assert.equal(addBrand([], '   ', 'bank').ok, false);
  assert.equal(addBrand([], 'x'.repeat(25), 'bank').ok, false);
  assert.equal(addBrand([], 'BCA', 'bank').ok, false, 'preset name is taken');
  assert.equal(addBrand([custom('Jago')], 'jago', 'bank').ok, false, 'case-insensitive');
});

test('removing refuses while an active account uses the brand', () => {
  const brands = [custom('Jago')];
  const accounts = [{ nama_akun: 'jago' }];

  const blocked = removeBrand(brands, 'Jago', accounts);
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /dipakai akun aktif/);
  assert.equal(blocked.brands.length, 1, 'list untouched');

  assert.equal(removeBrand(brands, 'Jago', []).ok, true);
  assert.equal(removeBrand(brands, 'Jago', [{ nama_akun: 'BCA' }]).ok, true);
});

test('removing a preset is refused', () => {
  const blocked = removeBrand([], 'BCA', []);
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /bawaan/);
});

test('rename updates only the custom brand and keeps its pillar', () => {
  const brands = [custom('Jago', 'ewallet'), custom('SeaBank')];
  const result = renameBrand(brands, 'Jago', 'Jago Syariah');

  assert.equal(result.ok, true);
  assert.deepEqual(result.brands.map((b) => b.name), ['Jago Syariah', 'SeaBank']);
  assert.equal(result.brands[0].tipe, 'ewallet');
  assert.equal(result.name, 'Jago Syariah');
});

test('rename refuses a preset, an empty name and a collision', () => {
  const brands = [custom('Jago'), custom('SeaBank')];

  assert.equal(renameBrand(brands, 'BCA', 'BCA Baru').ok, false, 'preset');
  assert.equal(renameBrand(brands, 'Jago', '  ').ok, false, 'empty');
  assert.equal(renameBrand(brands, 'Jago', 'seabank').ok, false, 'collision with sibling');
  assert.equal(renameBrand(brands, 'Jago', 'GoPay').ok, false, 'collision with preset');
});

test('rename to the same name with different casing is allowed', () => {
  const result = renameBrand([custom('jago')], 'jago', 'Jago');
  assert.equal(result.ok, true);
  assert.equal(result.brands[0].name, 'Jago');
});

test('groups presets and custom brands by pillar, presets always present', () => {
  const groups = groupBrands([custom('Jago', 'ewallet')]);
  assert.deepEqual(groups.map((g) => g.label), ['Bank', 'E-Wallet', 'Investasi']);

  const ewallet = groups.find((g) => g.tipe === 'ewallet');
  assert.deepEqual(ewallet.brands.map((b) => b.name).slice(-1), ['Jago']);
  assert.ok(ewallet.brands.some((b) => b.name === 'GoPay'), 'presets survive');

  // A custom brand must not displace its whole group's presets.
  const bank = groups.find((g) => g.tipe === 'bank');
  assert.ok(bank.brands.some((b) => b.name === 'BCA'));
  assert.ok(bank.brands.every((b) => b.custom === false));

  assert.deepEqual(groupBrands().map((g) => g.label), ['Bank', 'E-Wallet', 'Investasi']);
});

test('presets are never marked custom', () => {
  assert.ok(PRESET_BRANDS.every((b) => b.custom === false));
  assert.equal(PRESET_BRANDS.length, 14, 'no preset was dropped');
});

// ─── archive rules ────────────────────────────────────────────────────────────

const archivedBy = (names) => (namaAkun) => isArchivedName(names, namaAkun);

test('archived accounts leave the total and the picker but stay listed', () => {
  const accounts = [
    { nama_akun: 'BCA', saldo: 1000 },
    { nama_akun: 'Mandiri', saldo: 2000 },
  ];
  const isArchived = archivedBy(['mandiri']);

  assert.deepEqual(activeAccounts(accounts, isArchived).map((a) => a.nama_akun), ['BCA']);
  assert.deepEqual(archivedAccounts(accounts, isArchived).map((a) => a.nama_akun), ['Mandiri']);

  // The total is the sum of active rows only.
  const total = activeAccounts(accounts, isArchived).reduce((s, a) => s + a.saldo, 0);
  assert.equal(total, 1000);
});

test('archive matching is case and whitespace insensitive', () => {
  const accounts = [{ nama_akun: 'BCA', saldo: 1 }];
  assert.equal(activeAccounts(accounts, archivedBy(['  bca '])).length, 0);
  assert.equal(activeAccounts(accounts, archivedBy([])).length, 1);
});

test('rename refusal does not mutate the list', () => {
  const brands = [custom('Jago')];
  const result = renameBrand(brands, 'Jago', 'BCA');
  assert.equal(result.ok, false);
  assert.deepEqual(result.brands.map((b) => b.name), ['Jago']);
});

test('a brand picked for a new account yields its pillar directly, no second step', () => {
  // The add flow stores the brand and hands the balance sheet the pillar, so the
  // user never answers "which pillar?" as a separate question.
  const brand = PRESET_BRANDS.find((b) => b.name === 'GoPay');
  assert.equal(brand.tipe, 'ewallet');
  assert.equal(suggestPillar('GoPay'), brand.tipe);

  const mine = addBrand([], 'SeaBank', suggestPillar('SeaBank'));
  assert.equal(mine.ok, true);
  assert.equal(mine.brands[0].tipe, 'bank', 'unknown brand lands on the default suggestion');
});
