import assert from 'node:assert/strict';
import test from 'node:test';
import type { CardListItem, ListDetail } from '../../types/list.ts';
import {
  deleteCachedListDetail,
  getCachedListDetail,
  setCachedListDetail,
} from '../listDetailCache.ts';

function detailFixture(id: number): ListDetail {
  const items: CardListItem[] = [];

  return {
    id,
    name: `Lista ${id}`,
    createdAt: 1000,
    lastAccessedAt: 1000,
    lastRefreshedAt: null,
    items,
    cardCount: 0,
    estimatedValueUsdCents: 0,
  };
}

test('stores and returns the detail by id', () => {
  setCachedListDetail(detailFixture(1));

  assert.equal(getCachedListDetail(1)?.name, 'Lista 1');
  assert.equal(getCachedListDetail(2), null);
});

test('updating the same id replaces the entry (and refreshes its position)', () => {
  setCachedListDetail(detailFixture(1));
  setCachedListDetail(detailFixture(2));
  setCachedListDetail({ ...detailFixture(1), name: 'Renomeada' });

  assert.equal(getCachedListDetail(1)?.name, 'Renomeada');
  assert.equal(getCachedListDetail(2)?.name, 'Lista 2');
});

test('evicts the oldest entry when exceeding the limit', () => {
  for (let id = 1; id <= 25; id += 1) {
    setCachedListDetail(detailFixture(id));
  }

  assert.equal(getCachedListDetail(1), null);
  assert.equal(getCachedListDetail(2)?.id, 2);
  assert.equal(getCachedListDetail(25)?.id, 25);
});

test('deleteCachedListDetail removes the entry', () => {
  setCachedListDetail(detailFixture(7));
  deleteCachedListDetail(7);

  assert.equal(getCachedListDetail(7), null);
});
