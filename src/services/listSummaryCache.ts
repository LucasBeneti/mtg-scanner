import type { ListSummary } from '../types/list';

const CAP = 100;

let cachedSummaries: ListSummary[] = [];

export function getCachedListSummaries(): ListSummary[] {
  return cachedSummaries;
}

export function replaceCachedListSummaries(summaries: ListSummary[]): void {
  cachedSummaries = summaries.slice(0, CAP);
}

export function mergeCachedListSummaries(recent: ListSummary[]): void {
  const recentIds = new Set(recent.map((summary) => summary.id));

  cachedSummaries = [
    ...recent,
    ...cachedSummaries.filter((summary) => !recentIds.has(summary.id)),
  ].slice(0, CAP);
}

export function deleteCachedListSummary(listId: number): void {
  cachedSummaries = cachedSummaries.filter((summary) => summary.id !== listId);
}
