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

test('replace stores the full canonical array', () => {
  replaceCachedListSummaries([summaryFixture(1), summaryFixture(2)]);

  assert.deepEqual(
    getCachedListSummaries().map((summary) => summary.id),
    [1, 2],
  );
});

test('merge puts recent items on top without duplicating ids', () => {
  replaceCachedListSummaries([
    summaryFixture(1),
    summaryFixture(2),
    summaryFixture(3),
  ]);

  mergeCachedListSummaries([summaryFixture(2), summaryFixture(4)]);

  assert.deepEqual(
    getCachedListSummaries().map((summary) => summary.id),
    [2, 4, 1, 3],
  );
});

test('merge into an empty cache creates the array with recent items', () => {
  replaceCachedListSummaries([]);

  mergeCachedListSummaries([summaryFixture(5), summaryFixture(6)]);

  assert.deepEqual(
    getCachedListSummaries().map((summary) => summary.id),
    [5, 6],
  );
});

test('deleteCachedListSummary removes a list (deletion)', () => {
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
