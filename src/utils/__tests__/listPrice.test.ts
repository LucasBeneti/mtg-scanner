import assert from 'node:assert/strict';
import test from 'node:test';
import type { CardListItem } from '../../types/list.ts';
import {
  getEffectiveUnitPriceSource,
  getEffectiveUnitPriceUsdCents,
} from '../listPrice.ts';

type PriceFields = Pick<
  CardListItem,
  'priceOverrideUsdCents' | 'currentPriceUsdCents' | 'entryPriceUsdCents'
>;

function priceItem(overrides: Partial<PriceFields> = {}): PriceFields {
  return {
    priceOverrideUsdCents: null,
    currentPriceUsdCents: null,
    entryPriceUsdCents: null,
    ...overrides,
  };
}

test('preço efetivo segue override → atual → entrada', () => {
  assert.equal(
    getEffectiveUnitPriceUsdCents(
      priceItem({
        priceOverrideUsdCents: 1200,
        currentPriceUsdCents: 900,
        entryPriceUsdCents: 700,
      }),
    ),
    1200,
  );

  assert.equal(
    getEffectiveUnitPriceUsdCents(
      priceItem({ currentPriceUsdCents: 900, entryPriceUsdCents: 700 }),
    ),
    900,
  );

  assert.equal(
    getEffectiveUnitPriceUsdCents(priceItem({ entryPriceUsdCents: 700 })),
    700,
  );

  assert.equal(getEffectiveUnitPriceUsdCents(priceItem()), null);
});

test('override de zero ainda vence os demais preços', () => {
  assert.equal(
    getEffectiveUnitPriceUsdCents(
      priceItem({
        priceOverrideUsdCents: 0,
        currentPriceUsdCents: 900,
        entryPriceUsdCents: 700,
      }),
    ),
    0,
  );
});

test('origem do preço efetivo acompanha a precedência', () => {
  assert.equal(
    getEffectiveUnitPriceSource(
      priceItem({
        priceOverrideUsdCents: 1200,
        currentPriceUsdCents: 900,
        entryPriceUsdCents: 700,
      }),
    ),
    'manual',
  );

  assert.equal(
    getEffectiveUnitPriceSource(
      priceItem({ currentPriceUsdCents: 900, entryPriceUsdCents: 700 }),
    ),
    'current',
  );

  assert.equal(
    getEffectiveUnitPriceSource(priceItem({ entryPriceUsdCents: 700 })),
    'entry',
  );

  assert.equal(getEffectiveUnitPriceSource(priceItem()), 'none');
});
