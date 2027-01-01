/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Account, Tx } from '../src/models/types';
import type { FinancialGoal } from '../src/models/financialGoals';
import type { FinancialProfile } from '../src/models/financialIntelligence';
import { transactionAccounts, selectTransactionAccount, isPillarNamedAccount } from '../src/models/accountSelection';
import { calculatePillars, calculateTotalPortfolio } from '../src/controllers/services/autoPortfolioService';
import { aggregateMonthToDateRoles, calcGoalProgress, calcGoalProjection, computeFinancialPosition, computeSafeToSpend, requiredMonthly } from '../src/services/financialCalculationEngine';
import { buildDateResult, parseIsoOrDisplayDate } from '../src/utils/date';

const user = 'test-user';
const account = (id: string, nama_akun: string, tipe: Account['tipe'], saldo: number): Account => ({
  account_id: `00000000-0000-0000-0000-${id.padStart(12, '0')}`, user_id: user, nama_akun, tipe, saldo, updated_at: '',
});
const defaults = [account('1', 'Bank', 'bank', 0), account('2', 'E-Wallet', 'ewallet', 0), account('3', 'Investasi', 'investasi', 0)];
const named = [account('4', 'Bibit', 'investasi', 500_000), account('5', 'GoPay', 'ewallet', 300_000), account('6', 'Mandiri', 'bank', 700_000)];
const local = { ...named[2], user_id: 1, account_id: 6 };

test('only active named accounts available to this user can be selected', () => {
  const eligible = transactionAccounts([...defaults, ...named, local, { ...named[2], user_id: 'other' }], user, name => name === 'GoPay');
  assert.deepEqual(eligible.map(a => a.nama_akun), ['Bibit', 'Mandiri']);
  assert.equal(selectTransactionAccount(eligible, named[2].account_id), named[2]);
  for (const id of [null, undefined, 6, named[1].account_id]) assert.equal(selectTransactionAccount(eligible, id), undefined);
  assert.equal(selectTransactionAccount([], named[2].account_id), undefined);
  assert.equal(selectTransactionAccount(transactionAccounts([local], 1, () => false), '6'), undefined);
  assert.equal(selectTransactionAccount(transactionAccounts([local], 1, () => false), 6), local);
});

test('generic pillar rows still count toward totals and are only hidden from the render list', () => {
  const accounts = [...named, ...defaults];
  assert.equal(calculateTotalPortfolio(accounts), 1_500_000);
  assert.deepEqual(calculatePillars(accounts), { bank: 700_000, ewallet: 300_000, investasi: 500_000 });
  assert.deepEqual(accounts.filter(a => !isPillarNamedAccount(a)).map(a => a.nama_akun), ['Bibit', 'GoPay', 'Mandiri']);
});

test('pillar names hide regardless of saldo, link or tipe', () => {
  for (const nama_akun of ['Bank', 'bank', 'E-Wallet', 'e-wallet', 'Investasi', 'investasi']) {
    assert.equal(isPillarNamedAccount({ ...named[2], nama_akun }), true);
  }
  assert.equal(isPillarNamedAccount({ ...defaults[0], saldo: 50_000 }), true);
  assert.equal(isPillarNamedAccount(local), false);
  // Name decides: a renamed tipe on a row still called "Bank" is still seed noise.
  assert.equal(isPillarNamedAccount({ ...defaults[0], tipe: 'investasi' }), true);
  for (const nama_akun of ['BCA', 'Bibit', 'GoPay']) assert.equal(isPillarNamedAccount({ ...named[0], nama_akun }), false);
});

const reference = new Date(2027, 0, 1, 12);
const goal: FinancialGoal = { id: 'goal', user_id: user, name: 'Target', goal_type: 'custom', target_amount: 13_500_000, initial_progress: 500_000, monthly_allocation: 250_000, target_date: '2027-06-30', status: 'in_progress' };

test('calendar returns the chosen date-only value, including leap day', () => {
  assert.equal(buildDateResult(2027, 5, 30).isoDate, '2027-06-30');
  assert.equal(parseIsoOrDisplayDate('2028-02-29').isoDate, '2028-02-29');
});

test('deadline pace: 52 months needed, 6 months left, deadline projected date', () => {
  const projection = calcGoalProjection(goal, 500_000, reference);
  assert.equal(projection.remainingTarget, 13_000_000);
  assert.equal(projection.progressPercentage, 3.7);
  assert.equal(projection.projectedMonths, 52);
  assert.equal(projection.monthsUntilDeadline, 6);
  assert.equal(projection.deadlineStatus, 'DELAYED');
  assert.equal(projection.isTargetMet, false);
});

test('no deadline keeps pure pace and reports no deadline', () => {
  const projection = calcGoalProjection({ ...goal, target_date: null }, 500_000, reference);
  assert.equal(projection.projectedMonths, 52);
  assert.equal(projection.monthsUntilDeadline, null);
  assert.equal(projection.deadlineStatus, 'NO_DEADLINE');
});

test('on track when pace fits the remaining months', () => {
  const fast = calcGoalProjection({ ...goal, monthly_allocation: 3_000_000 }, 500_000, reference);
  assert.equal(fast.projectedMonths, 5);
  assert.equal(fast.monthsUntilDeadline, 6);
  assert.equal(fast.deadlineStatus, 'ON_TRACK');
});

test('zero allocation without deadline is unreachable but not delayed', () => {
  assert.equal(calcGoalProjection({ ...goal, monthly_allocation: 0, target_date: null }, 500_000, reference).deadlineStatus, 'NO_DEADLINE');
  assert.equal(calcGoalProjection({ ...goal, monthly_allocation: 0, target_date: null }, 500_000, reference).projectedMonths, null);
});

test('setMonth clamps to the last day instead of overflowing, dates stay date-only', () => {
  // Remaining 1,000,000 / 1,000,000 per month = 1 month.
  const g = { ...goal, monthly_allocation: 1_000_000, target_amount: 1_500_000, target_date: null };
  assert.equal(calcGoalProjection(g, 500_000, new Date(2027, 0, 31, 12)).projectedCompletionDate, '2027-02-28');
  assert.equal(calcGoalProjection(g, 500_000, new Date(2027, 0, 30, 12)).projectedCompletionDate, '2027-02-28');
  assert.equal(calcGoalProjection(g, 500_000, new Date(2027, 1, 28, 12)).projectedCompletionDate, '2027-03-28');
  // Leap year: 31 Jan 2028 + 1 month clamps to 29 Feb.
  assert.equal(calcGoalProjection(g, 500_000, new Date(2028, 0, 31, 12)).projectedCompletionDate, '2028-02-29');
});

test('goal commitments and payments are protected once; projection never moves account balance', () => {
  const profile: FinancialProfile = {
    user_id: user, employment_status: 'karyawan', monthly_income: 3_000_000, income_stability: 'tetap',
    monthly_essential_expenses: 1_500_000, monthly_debt_payments: 100_000, emergency_fund: 3_000_000,
    dependents: 0, monthly_safety_allocation: 200_000, goal_state: 'active', primary_goal: 'Target legacy',
    goal_target_amount: null, goal_target_date: null, goal_monthly_allocation: 900_000,
    risk_tolerance: null, investment_experience: null, profile_step_completed: 3,
  };
  const contribution: Tx = { id: 71, name: 'Alokasi', date: '2027-01-01', amount: 250_000, income: false, cat: 'Tabungan', goal_id: goal.id, financial_role_override: 'goal_contribution' };
  const spend: Tx = { id: 72, name: 'Belanja', date: '2027-01-01', amount: 100_000, income: false, cat: 'Belanja', financial_role_override: 'flexible' };
  const roles = aggregateMonthToDateRoles([contribution, spend], '2027-01');
  const plannedOnly = aggregateMonthToDateRoles([spend], '2027-01');
  assert.equal(calcGoalProgress(goal, [contribution, spend]), 750_000);
  assert.equal(computeSafeToSpend(profile, plannedOnly, [goal]).amount, 850_000);
  assert.equal(computeSafeToSpend(profile, roles, [goal]).amount, 850_000);
  assert.equal(computeSafeToSpend(profile, roles, [goal]).breakdown?.goalProtected, 250_000);
  assert.equal(computeFinancialPosition(roles).netCashFlow, -350_000);
  assert.equal(computeFinancialPosition(roles).status, 'recorded_cash_flow_deficit');
  for (const status of ['paused', 'completed'] as const) {
    const result = computeSafeToSpend(profile, plannedOnly, [{ ...goal, status }]);
    assert.equal(result.breakdown?.goalPlannedSource, 'goals_table');
    assert.equal(result.breakdown?.goalPlanned, 0);
    assert.equal(result.amount, 1_100_000);
    assert.equal(computeSafeToSpend(profile, roles, [{ ...goal, status }]).amount, 850_000);
  }
  calcGoalProjection(goal, calcGoalProgress(goal, []), reference);
  assert.equal(calculateTotalPortfolio(named), 1_500_000);
});
// ─── card copy: deadline replaces pure pace ───────────────────────────────────

test('required monthly pace follows the deadline, and guards zero months', () => {
  assert.equal(requiredMonthly(13_000_000, 6), 2_166_667);
  assert.equal(requiredMonthly(13_000_000, 52), 250_000);
  assert.equal(requiredMonthly(5_000, 0), 5_000, 'past-due deadline needs it all now');
});

// ─── follow-up 7: the account count must not include pillar seed rows ─────────
import { brandAccountCount, accountCountLabel, renderableAccounts } from '../src/models/accountSelection';

const bca = account('9', 'BCA', 'bank', 1_950_000);

test('account count excludes pillar rows so one brand account reads as one', () => {
  const mine = [...defaults, bca];
  assert.equal(brandAccountCount(mine, () => false), 1);
  assert.equal(brandAccountCount([...defaults, ...named], () => false), 3);
  assert.equal(brandAccountCount(defaults, () => false), 0);
  // Archived brand accounts are not "connected" any more.
  assert.equal(brandAccountCount(mine, name => name === 'BCA'), 0);
});

test('count label uses formal Indonesian and pluralises 1 vs N', () => {
  assert.equal(accountCountLabel(0), 'Belum ada akun terhubung');
  assert.equal(accountCountLabel(1), '1 akun terhubung');
  assert.equal(accountCountLabel(3), '3 akun terhubung');
});

test('archived count ignores pillar rows too', () => {
  const archivedNames = ['BCA'];
  const { active, archived } = renderableAccounts([...defaults, bca, named[1]], name => archivedNames.includes(name));
  assert.deepEqual(active.map(a => a.nama_akun), ['GoPay']);
  assert.deepEqual(archived.map(a => a.nama_akun), ['BCA']);
});
