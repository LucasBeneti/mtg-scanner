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

test('guarda e devolve o detalhe por id', () => {
  setCachedListDetail(detailFixture(1));

  assert.equal(getCachedListDetail(1)?.name, 'Lista 1');
  assert.equal(getCachedListDetail(2), null);
});

test('atualização do mesmo id substitui a entrada (e renova a posição)', () => {
  setCachedListDetail(detailFixture(1));
  setCachedListDetail(detailFixture(2));
  setCachedListDetail({ ...detailFixture(1), name: 'Renomeada' });

  assert.equal(getCachedListDetail(1)?.name, 'Renomeada');
  assert.equal(getCachedListDetail(2)?.name, 'Lista 2');
});

test('descarta a entrada mais antiga ao passar do limite', () => {
  for (let id = 1; id <= 25; id += 1) {
    setCachedListDetail(detailFixture(id));
  }

  // CAP = 24: a lista 1 (inserida primeiro) sai; a 2 e a 25 continuam.
  assert.equal(getCachedListDetail(1), null);
  assert.equal(getCachedListDetail(2)?.id, 2);
  assert.equal(getCachedListDetail(25)?.id, 25);
});

test('deleteCachedListDetail remove a entrada', () => {
  setCachedListDetail(detailFixture(7));
  deleteCachedListDetail(7);

  assert.equal(getCachedListDetail(7), null);
});
