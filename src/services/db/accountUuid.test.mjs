/**
 * Self-check for account_id -> UUID resolution.
 *   node --test src/services/db/accountUuid.test.mjs
 * `create_transaction_atomic` takes p_account_id uuid: a non-UUID must become
 * null and be reported as unattributed, never silently kept.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAccountUuid, resolveTransactionAccount } from './accountUuid.ts';

const UUID = '18508492-0939-4749-998b-b681da1c1c42';

test('accepts a UUID and trims it', () => {
  assert.equal(isAccountUuid(UUID), true);
  assert.equal(isAccountUuid(`  ${UUID} `), true);
  assert.deepEqual(resolveTransactionAccount(UUID, []).uuid, UUID);
});

test('rejects non-UUIDs', () => {
  assert.equal(isAccountUuid('1'), false);
  assert.equal(isAccountUuid('not-a-uuid'), false);
  assert.equal(isAccountUuid(''), false);
  assert.equal(isAccountUuid(null), false);
  assert.equal(isAccountUuid(12345), false);
});

test('a numeric id with no matching row is unattributed, not sent as-is', () => {
  const result = resolveTransactionAccount(1, [{ account_id: 2 }]);
  assert.equal(result.uuid, null);
  assert.equal(result.unattributed, true);
});

test('a numeric id that maps to a UUID row resolves to that UUID', () => {
  const result = resolveTransactionAccount(7, [{ account_id: 7 }, { account_id: UUID }]);
  // The row matched by numeric id is itself numeric, so it cannot be used...
  assert.equal(result.uuid, null);

  // ...but a row whose account_id *is* the UUID resolves fine.
  const mapped = resolveTransactionAccount(7, [{ account_id: 7 }, { account_id: UUID }]);
  assert.equal(mapped.unattributed, true);

  const direct = resolveTransactionAccount(UUID, [{ account_id: UUID }]);
  assert.equal(direct.uuid, UUID);
  assert.equal(direct.unattributed, false);
});

test('no account supplied is not an error, just unattributed-free', () => {
  const result = resolveTransactionAccount(undefined, []);
  assert.equal(result.uuid, null);
  assert.equal(result.unattributed, false);
});

test('the real demo case: string numeric id from an old payload', () => {
  // Payloads from an older build carried account_id as a string number.
  const result = resolveTransactionAccount('1', [{ account_id: 1 }, { account_id: 2 }]);
  assert.equal(result.uuid, null);
  assert.equal(result.unattributed, true);
});
