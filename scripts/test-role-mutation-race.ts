import {
  enqueueRoleOverrideWrite,
  resolveRoleMutationOutcome,
} from '../src/controllers/useTransactions';
import { FinancialRole, Tx } from '../src/models/types';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(`FAIL: ${message}`);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const initial: Tx = {
  id: 'race-1',
  name: 'Belanja',
  date: '2026-11-06',
  cat: 'Belanja',
  amount: 10000,
  income: false,
  financial_role_override: 'unknown',
  resolved_financial_role: 'unknown',
};

async function verifyScenario(
  firstOutcome: boolean | 'throw',
  secondOutcome: boolean | 'throw',
  expectedRole: FinancialRole
) {
  const tails = new Map<string | number, Promise<void>>();
  const gates = [deferred<boolean>(), deferred<boolean>()];
  const calls: FinancialRole[] = [];
  let active = 0;
  let maxActive = 0;

  const write = (
    role: FinancialRole,
    gate: ReturnType<typeof deferred<boolean>>,
    outcome: boolean | 'throw'
  ) =>
    enqueueRoleOverrideWrite(tails, initial.id, async () => {
      calls.push(role);
      active += 1;
      maxActive = Math.max(maxActive, active);
      const ok = await gate.promise;
      active -= 1;
      if (outcome === 'throw') throw new Error(`remote error on ${role}`);
      return ok;
    });

  const first = write('essential', gates[0], firstOutcome);
  const second = write('flexible', gates[1], secondOutcome);

  // Microtask yields: first call must start, second must not start while first is pending.
  await Promise.resolve();
  assert(calls.join(',') === 'essential', 'first write must start while second waits in queue');
  assert(tails.has(initial.id), 'queue tail must exist while writes are in flight');

  if (firstOutcome === 'throw') {
    gates[0].resolve(false);
  } else {
    gates[0].resolve(firstOutcome);
  }

  const firstResult = await first;
  assert(firstResult === (firstOutcome === true), 'first write result must reflect its outcome');
  assert(
    tails.has(initial.id),
    'queue tail must NOT be cleaned up when first write finishes while second is queued'
  );

  // Allow microtask to advance second write
  await Promise.resolve();
  assert(calls.join(',') === 'essential,flexible', 'second write must run after first settles');

  if (secondOutcome === 'throw') {
    gates[1].resolve(false);
  } else {
    gates[1].resolve(secondOutcome);
  }

  const secondResult = await second;
  assert(secondResult === (secondOutcome === true), 'second write result must reflect its outcome');
  assert(maxActive === 1, 'same transaction remote writes must never overlap');
  assert(!tails.has(initial.id), 'settled current queue tail must be cleaned up when done');

  // Verify UI reconciliation state matches invocation order and rollback logic
  const resolvedFirst = resolveRoleMutationOutcome(
    initial,
    'essential',
    firstResult,
    false
  );
  const resolvedSecond = resolveRoleMutationOutcome(
    resolvedFirst.confirmed,
    'flexible',
    secondResult,
    true
  );
  const finalTx = resolvedSecond.rollback ?? resolvedSecond.confirmed;
  assert(
    finalTx.financial_role_override === expectedRole,
    `final role must be ${expectedRole} for first=${firstOutcome}, second=${secondOutcome}`
  );
}

async function verifyIndependentTransactions() {
  const tails = new Map<string | number, Promise<void>>();
  const gateA = deferred<boolean>();
  const gateB = deferred<boolean>();
  const calls: string[] = [];

  const firstA = enqueueRoleOverrideWrite(tails, 'tx-A', async () => {
    calls.push('start:A');
    await gateA.promise;
    calls.push('end:A');
    return true;
  });

  const firstB = enqueueRoleOverrideWrite(tails, 'tx-B', async () => {
    calls.push('start:B');
    await gateB.promise;
    calls.push('end:B');
    return true;
  });

  await Promise.resolve();
  assert(
    calls.includes('start:A') && calls.includes('start:B'),
    'different transactions must not block each other'
  );

  gateA.resolve(true);
  gateB.resolve(true);
  await Promise.all([firstA, firstB]);
  assert(!tails.has('tx-A') && !tails.has('tx-B'), 'both tails must clean up independently');
}

async function main() {
  await verifyScenario(true, true, 'flexible');
  await verifyScenario(true, false, 'essential');
  await verifyScenario(false, true, 'flexible');
  await verifyScenario(false, false, 'unknown');
  await verifyScenario('throw', true, 'flexible');
  await verifyScenario(true, 'throw', 'essential');
  await verifyIndependentTransactions();

  console.log('PASS: serialized role writes verified across all outcomes, exceptions, and multi-tx independence.');
}

void main();
