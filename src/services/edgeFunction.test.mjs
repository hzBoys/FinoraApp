/**
 * Runnable self-check for the shared AI invoke wrapper.
 *   node --test src/services/edgeFunction.test.mjs
 * No framework deps: exercises timeout, one retry, error humanising.
 * The .mjs file imports the .ts directly (node strips types natively).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  invokeEdgeFunction,
  humanizeFunctionFailure,
} from './edgeFunction.ts';

const ok = (data) => async () => ({ data, error: null });

test('returns data on the first attempt', async () => {
  const data = await invokeEdgeFunction(ok({ result: 1 }), { timeoutMs: 200 });
  assert.deepEqual(data, { result: 1 });
});

test('retries a 503 once, then succeeds', async () => {
  let calls = 0;
  const invoke = async () => {
    calls += 1;
    if (calls === 1) {
      return { data: null, error: { message: 'high demand', context: { status: 503 } } };
    }
    return { data: { result: 2 }, error: null };
  };
  const data = await invokeEdgeFunction(invoke, { timeoutMs: 500 });
  assert.equal(calls, 2);
  assert.deepEqual(data, { result: 2 });
});

test('gives up after one retry and throws a readable error', async () => {
  let calls = 0;
  const invoke = async () => {
    calls += 1;
    return { data: null, error: { message: 'high demand', context: { status: 503 } } };
  };
  await assert.rejects(
    () => invokeEdgeFunction(invoke, { timeoutMs: 500 }),
    (err) => {
      assert.equal(err.status, 503);
      assert.match(err.message, /sedang sibuk/);
      return true;
    }
  );
  assert.equal(calls, 2, 'one retry only');
});

test('times out an attempt that never resolves', async () => {
  let calls = 0;
  const invoke = () => {
    calls += 1;
    return new Promise(() => {}); // never settles
  };
  await assert.rejects(
    () => invokeEdgeFunction(invoke, { timeoutMs: 40, retries: 1 }),
    (err) => {
      assert.equal(err.status, 408);
      return true;
    }
  );
  assert.equal(calls, 2, 'timeout retried once');
});

test('honours retryOnTimeout: false', async () => {
  let calls = 0;
  const invoke = () => {
    calls += 1;
    return new Promise(() => {});
  };
  await assert.rejects(() =>
    invokeEdgeFunction(invoke, { timeoutMs: 30, retryOnTimeout: false })
  );
  assert.equal(calls, 1);
});

test('does not retry a 400', async () => {
  let calls = 0;
  const invoke = async () => {
    calls += 1;
    return { data: null, error: { message: 'bad image', context: { status: 400 } } };
  };
  await assert.rejects(() =>
    invokeEdgeFunction(invoke, { timeoutMs: 200 })
  );
  assert.equal(calls, 1);
});

test('retries a transport failure that never produces a response', async () => {
  let calls = 0;
  const invoke = async () => {
    calls += 1;
    if (calls === 1) throw new Error('Network request failed');
    return { data: { result: 3 }, error: null };
  };
  const data = await invokeEdgeFunction(invoke, { timeoutMs: 300 });
  assert.equal(calls, 2);
  assert.deepEqual(data, { result: 3 });
});

test('humanizes the statuses the UI can actually hit', () => {
  assert.match(humanizeFunctionFailure(0, ''), /terputus/);
  assert.match(humanizeFunctionFailure(429, ''), /Kuota/);
  assert.match(humanizeFunctionFailure(401, ''), /Sesi login/);
  assert.match(humanizeFunctionFailure(408, ''), /tidak merespons/);
});
