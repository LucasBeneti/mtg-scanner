import assert from 'node:assert/strict';
import test from 'node:test';
import type { CardListItem, ListDetail } from '../../types/list.ts';
import {
  calculateListTotals,
  getEffectiveUnitPriceSource,
  getEffectiveUnitPriceUsdCents,
  listDetailsEqual,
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

function snapshotFixture() {
  return {
    id: 'card-1',
    name: 'Lightning Bolt',
    setCode: 'lea',
    setName: 'Limited Edition Alpha',
    collectorNumber: '94',
    rarity: 'rare' as const,
    typeLine: 'Instant',
    imageUriNormal: null,
    finishes: ['normal' as const],
  };
}

function listItemFixture(overrides: Partial<CardListItem> = {}): CardListItem {
  return {
    id: 1,
    listId: 1,
    cardId: 'card-1',
    setCode: 'lea',
    collectorNumber: '94',
    finish: 'normal',
    quantity: 1,
    snapshot: snapshotFixture(),
    entryPriceUsdCents: null,
    lastAddedAt: 1000,
    currentPriceUsdCents: null,
    priceUpdatedAt: null,
    priceOverrideUsdCents: null,
    priceOverrideNote: null,
    priceOverrideUpdatedAt: null,
    createdAt: 1000,
    ...overrides,
  };
}

function detailFixture(overrides: Partial<ListDetail> = {}): ListDetail {
  return {
    id: 1,
    name: 'Deck',
    createdAt: 1000,
    lastAccessedAt: 1000,
    lastRefreshedAt: null,
    items: [listItemFixture()],
    cardCount: 1,
    estimatedValueUsdCents: 0,
    ...overrides,
  };
}

test('calculateListTotals soma cópias e valor estimado', () => {
  const totals = calculateListTotals([
    listItemFixture({ id: 1, quantity: 2, currentPriceUsdCents: 500 }),
    listItemFixture({ id: 2, quantity: 1, entryPriceUsdCents: 250 }),
  ]);

  assert.equal(totals.cardCount, 3);
  assert.equal(totals.estimatedValueUsdCents, 1250);
});

test('calculateListTotals usa o preço efetivo de cada item', () => {
  const totals = calculateListTotals([
    listItemFixture({
      id: 1,
      quantity: 2,
      priceOverrideUsdCents: 1200,
      currentPriceUsdCents: 900,
    }),
    listItemFixture({ id: 2, quantity: 3, currentPriceUsdCents: null }),
  ]);

  assert.equal(totals.cardCount, 5);
  assert.equal(totals.estimatedValueUsdCents, 2400);
});

test('listDetailsEqual aceita detalhes idênticos campo a campo', () => {
  assert.equal(listDetailsEqual(detailFixture(), detailFixture()), true);
});

test('listDetailsEqual ignora lastAccessedAt (tocada a cada abertura)', () => {
  const next = detailFixture({ lastAccessedAt: 999_999 });

  assert.equal(listDetailsEqual(detailFixture(), next), true);
});

test('listDetailsEqual detecta mudanças de quantidade e de preços', () => {
  const quantityChanged = detailFixture({
    items: [listItemFixture({ quantity: 2 })],
  });

  assert.equal(listDetailsEqual(detailFixture(), quantityChanged), false);

  const priceChanged = detailFixture({
    items: [listItemFixture({ currentPriceUsdCents: 900 })],
  });

  assert.equal(listDetailsEqual(detailFixture(), priceChanged), false);
});

test('listDetailsEqual considera a ordem dos itens', () => {
  const first = listItemFixture({ id: 1, lastAddedAt: 2000 });
  const second = listItemFixture({ id: 2, lastAddedAt: 1000 });

  assert.equal(
    listDetailsEqual(
      detailFixture({ items: [first, second] }),
      detailFixture({ items: [second, first] }),
    ),
    false,
  );
});

test('listDetailsEqual detecta mudança no snapshot (ex.: URI de imagem)', () => {
  const imageChanged = detailFixture({
    items: [
      listItemFixture({
        snapshot: { ...snapshotFixture(), imageUriNormal: 'https://x/img.jpg' },
      }),
    ],
  });

  assert.equal(listDetailsEqual(detailFixture(), imageChanged), false);
});

test('listDetailsEqual detecta item novo e item removido', () => {
  const extraItem = listItemFixture({ id: 2, lastAddedAt: 500 });

  assert.equal(
    listDetailsEqual(
      detailFixture(),
      detailFixture({ items: [listItemFixture(), extraItem] }),
    ),
    false,
  );

  assert.equal(
    listDetailsEqual(
      detailFixture(),
      detailFixture({ items: [], cardCount: 0, estimatedValueUsdCents: 0 }),
    ),
    false,
  );
});
