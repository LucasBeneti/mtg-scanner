import assert from 'node:assert/strict';
import test from 'node:test';
import type { FxRate } from '../../services/fxRatePolicy.ts';
import {
  createInitialFxRateState,
  deriveFxFlags,
  fxRateReducer,
  type FxRateState,
} from '../fxRateState.ts';

function rateFixture(fetchedAt = 1_000_000): FxRate {
  return {
    rateMicros: 5_500_000,
    rateDate: '2026-12-23',
    fetchedAt,
    source: 'frankfurter',
  };
}

function stateFixture(overrides: Partial<FxRateState> = {}): FxRateState {
  return {
    rate: null,
    isFetching: false,
    isStale: false,
    errorKey: null,
    ...overrides,
  };
}

test('creates initial state from a persisted snapshot', () => {
  const rate = rateFixture();

  assert.deepEqual(
    createInitialFxRateState({ rate, rateStale: true }),
    {
      rate,
      isFetching: false,
      isStale: true,
      errorKey: null,
    },
  );
  assert.deepEqual(createInitialFxRateState({ rate: null, rateStale: false }), {
    rate: null,
    isFetching: false,
    isStale: false,
    errorKey: null,
  });
});

test('starts a fetch without dropping existing data or errors', () => {
  const rate = rateFixture();
  const state = stateFixture({
    rate,
    isStale: true,
    errorKey: 'errors.loadRate',
  });

  assert.deepEqual(fxRateReducer(state, { type: 'fetchStarted' }), {
    rate,
    isFetching: true,
    isStale: true,
    errorKey: 'errors.loadRate',
  });
});

test('settles a successful network fetch', () => {
  const rate = rateFixture();
  const state = stateFixture({
    isFetching: true,
    errorKey: 'errors.loadRate',
  });

  assert.deepEqual(
    fxRateReducer(state, {
      type: 'fetchSettled',
      result: { rate, origin: 'network', failed: false, stale: false },
    }),
    {
      rate,
      isFetching: false,
      isStale: false,
      errorKey: null,
    },
  );
});

test('settles a failed refresh with a cached fallback and keeps a truthful error', () => {
  const rate = rateFixture();
  const state = stateFixture({ isFetching: true });

  assert.deepEqual(
    fxRateReducer(state, {
      type: 'fetchSettled',
      result: { rate, origin: 'cache', failed: true, stale: true },
    }),
    {
      rate,
      isFetching: false,
      isStale: true,
      errorKey: 'errors.loadRate',
    },
  );
});

test('keeps the existing rate when the service reports it unavailable', () => {
  const rate = rateFixture();
  const state = stateFixture({ rate, isFetching: true });

  assert.deepEqual(
    fxRateReducer(state, {
      type: 'fetchSettled',
      result: { rate: null, origin: 'none', failed: true, stale: true },
    }),
    {
      rate,
      isFetching: false,
      isStale: true,
      errorKey: 'errors.loadRate',
    },
  );
});

test('settles an unexpected fetch failure', () => {
  const rate = rateFixture();
  const state = stateFixture({ rate, isFetching: true });

  assert.deepEqual(fxRateReducer(state, { type: 'fetchFailed' }), {
    rate,
    isFetching: false,
    isStale: true,
    errorKey: 'errors.loadRate',
  });
});

test('clears the error without touching other fields', () => {
  const rate = rateFixture();
  const state = stateFixture({
    rate,
    isStale: true,
    errorKey: 'errors.loadRate',
  });

  assert.deepEqual(fxRateReducer(state, { type: 'clearError' }), {
    rate,
    isFetching: false,
    isStale: true,
    errorKey: null,
  });
});

test('restores a cached rate during legacy migration', () => {
  const rate = rateFixture();
  const state = stateFixture();

  assert.deepEqual(
    fxRateReducer(state, { type: 'cacheRestored', rate, stale: true }),
    {
      rate,
      isFetching: false,
      isStale: true,
      errorKey: null,
    },
  );
});

test('derives availability and loading flags from state', () => {
  const rate = rateFixture();

  assert.deepEqual(deriveFxFlags(stateFixture()), {
    isAvailable: false,
    isLoading: false,
    isRefreshing: false,
  });
  assert.deepEqual(deriveFxFlags(stateFixture({ isFetching: true })), {
    isAvailable: false,
    isLoading: true,
    isRefreshing: true,
  });
  assert.deepEqual(
    deriveFxFlags(stateFixture({ rate, isFetching: true })),
    {
      isAvailable: true,
      isLoading: false,
      isRefreshing: true,
    },
  );
  assert.deepEqual(deriveFxFlags(stateFixture({ rate })), {
    isAvailable: true,
    isLoading: false,
    isRefreshing: false,
  });
});
