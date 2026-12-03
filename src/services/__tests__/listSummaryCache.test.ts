import assert from 'node:assert/strict';
import test from 'node:test';
import type { ListSummary } from '../../types/list.ts';
import {
  deleteCachedListSummary,
  getCachedListSummaries,
  mergeCachedListSummaries,
  replaceCachedListSummaries,
} from '../listSummaryCache.ts';

function summaryFixture(id: number): ListSummary {
  return {
    id,
    name: `Lista ${id}`,
    cardCount: 1,
    estimatedValueUsdCents: 100,
    lastAccessedAt: 1000 - id,
    lastRefreshedAt: null,
  };
}

test('replace guarda o array canônico completo', () => {
  replaceCachedListSummaries([summaryFixture(1), summaryFixture(2)]);

  assert.deepEqual(
    getCachedListSummaries().map((summary) => summary.id),
    [1, 2],
  );
});

test('merge coloca os recentes no topo, sem duplicar ids', () => {
  replaceCachedListSummaries([
    summaryFixture(1),
    summaryFixture(2),
    summaryFixture(3),
  ]);

  // A lista 2 virou a mais recente: entra na frente e sai do restante.
  mergeCachedListSummaries([summaryFixture(2), summaryFixture(4)]);

  assert.deepEqual(
    getCachedListSummaries().map((summary) => summary.id),
    [2, 4, 1, 3],
  );
});

test('merge em cache vazio cria o array com os recentes', () => {
  replaceCachedListSummaries([]);

  mergeCachedListSummaries([summaryFixture(5), summaryFixture(6)]);

  assert.deepEqual(
    getCachedListSummaries().map((summary) => summary.id),
    [5, 6],
  );
});

test('deleteCachedListSummary remove uma lista (exclusão)', () => {
  replaceCachedListSummaries([
    summaryFixture(1),
    summaryFixture(2),
    summaryFixture(3),
  ]);

  deleteCachedListSummary(2);

  assert.deepEqual(
    getCachedListSummaries().map((summary) => summary.id),
    [1, 3],
  );
});
