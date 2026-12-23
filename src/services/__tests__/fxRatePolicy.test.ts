import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createLoadResult,
  FX_TTL_MS,
  isExpired,
  shouldUseCachedRate,
  type FxRate,
} from '../fxRatePolicy.ts';

const FETCHED_AT = 1_000_000;

function rateFixture(fetchedAt = FETCHED_AT): FxRate {
  return {
    rateMicros: 5_500_000,
    rateDate: '2026-12-23',
    fetchedAt,
    source: 'frankfurter',
  };
}

test('treats a missing rate as expired', () => {
  assert.equal(isExpired(null, FETCHED_AT), true);
});

test('treats a rate as fresh until the TTL boundary', () => {
  const rate = rateFixture();

  assert.equal(isExpired(rate, FETCHED_AT + FX_TTL_MS - 1), false);
});

test('treats a rate as expired at and after the TTL boundary', () => {
  const rate = rateFixture();

  assert.equal(isExpired(rate, FETCHED_AT + FX_TTL_MS), true);
  assert.equal(isExpired(rate, FETCHED_AT + FX_TTL_MS + 1), true);
});

test('uses a fresh cached rate unless a refresh is forced', () => {
  const rate = rateFixture();

  assert.equal(
    shouldUseCachedRate(rate, { now: FETCHED_AT + FX_TTL_MS - 1 }),
    true,
  );
  assert.equal(
    shouldUseCachedRate(rate, { force: true, now: FETCHED_AT + FX_TTL_MS - 1 }),
    false,
  );
});

test('does not use an expired or missing cached rate', () => {
  const rate = rateFixture();

  assert.equal(
    shouldUseCachedRate(rate, { now: FETCHED_AT + FX_TTL_MS }),
    false,
  );
  assert.equal(shouldUseCachedRate(null, { now: FETCHED_AT }), false);
});

test('classifies a fresh cache hit', () => {
  const rate = rateFixture();

  assert.deepEqual(
    createLoadResult({
      rate,
      origin: 'cache',
      failed: false,
      now: FETCHED_AT + FX_TTL_MS - 1,
    }),
    {
      rate,
      origin: 'cache',
      failed: false,
      stale: false,
    },
  );
});

test('classifies a network success as fresh', () => {
  const rate = rateFixture();

  assert.deepEqual(
    createLoadResult({
      rate,
      origin: 'network',
      failed: false,
      now: FETCHED_AT,
    }),
    {
      rate,
      origin: 'network',
      failed: false,
      stale: false,
    },
  );
});

test('classifies a failed refresh falling back to a fresh cached rate', () => {
  const rate = rateFixture();

  assert.deepEqual(
    createLoadResult({
      rate,
      origin: 'cache',
      failed: true,
      now: FETCHED_AT + 60_000,
    }),
    {
      rate,
      origin: 'cache',
      failed: true,
      stale: false,
    },
  );
});

test('classifies a failed refresh falling back to an expired cached rate', () => {
  const rate = rateFixture();

  assert.deepEqual(
    createLoadResult({
      rate,
      origin: 'cache',
      failed: true,
      now: FETCHED_AT + FX_TTL_MS,
    }),
    {
      rate,
      origin: 'cache',
      failed: true,
      stale: true,
    },
  );
});

test('classifies an unavailable rate after provider failure', () => {
  assert.deepEqual(
    createLoadResult({
      rate: null,
      origin: 'none',
      failed: true,
      now: FETCHED_AT,
    }),
    {
      rate: null,
      origin: 'none',
      failed: true,
      stale: true,
    },
  );
});
