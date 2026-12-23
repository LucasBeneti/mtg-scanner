import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isFxRate,
  parseCachedRateJson,
  parseDisplayCurrency,
  serializeFxRate,
} from '../fxPreferencesCodec.ts';
import type { FxRate } from '../fxRatePolicy.ts';

function rateFixture(): FxRate {
  return {
    rateMicros: 5_500_000,
    rateDate: '2026-12-23',
    fetchedAt: 1_000_000,
    source: 'frankfurter',
  };
}

test('parses valid display currencies', () => {
  assert.equal(parseDisplayCurrency('USD'), 'USD');
  assert.equal(parseDisplayCurrency('BRL'), 'BRL');
});

test('rejects invalid display currencies', () => {
  assert.equal(parseDisplayCurrency(null), null);
  assert.equal(parseDisplayCurrency(undefined), null);
  assert.equal(parseDisplayCurrency('EUR'), null);
  assert.equal(parseDisplayCurrency('brl'), null);
  assert.equal(parseDisplayCurrency(1), null);
});

test('accepts a valid FX rate object', () => {
  assert.equal(isFxRate(rateFixture()), true);
  assert.equal(
    isFxRate({ ...rateFixture(), rateDate: null, source: 'awesomeapi' }),
    true,
  );
});

test('rejects malformed FX rate values', () => {
  assert.equal(isFxRate(null), false);
  assert.equal(isFxRate('not-an-object'), false);
  assert.equal(isFxRate({ ...rateFixture(), rateMicros: 0 }), false);
  assert.equal(isFxRate({ ...rateFixture(), rateMicros: -1 }), false);
  assert.equal(isFxRate({ ...rateFixture(), rateMicros: Number.NaN }), false);
  assert.equal(isFxRate({ ...rateFixture(), fetchedAt: 'yesterday' }), false);
  assert.equal(isFxRate({ ...rateFixture(), fetchedAt: Number.NaN }), false);
  assert.equal(isFxRate({ ...rateFixture(), rateDate: 20261223 }), false);
  assert.equal(isFxRate({ ...rateFixture(), source: 'other' }), false);
});

test('parses a serialized cached rate', () => {
  const rate = rateFixture();

  assert.deepEqual(parseCachedRateJson(serializeFxRate(rate)), rate);
});

test('returns null for missing or corrupted cached rate JSON', () => {
  assert.equal(parseCachedRateJson(null), null);
  assert.equal(parseCachedRateJson(undefined), null);
  assert.equal(parseCachedRateJson(''), null);
  assert.equal(parseCachedRateJson('{broken'), null);
  assert.equal(parseCachedRateJson(JSON.stringify({ rateMicros: 1 })), null);
});
