import type { ListDetail } from '../types/list';

const CAP = 24;

const cache = new Map<number, ListDetail>();

export function getCachedListDetail(listId: number): ListDetail | null {
  return cache.get(listId) ?? null;
}

export function setCachedListDetail(detail: ListDetail): void {
  cache.delete(detail.id);
  cache.set(detail.id, detail);

  while (cache.size > CAP) {
    const oldest = cache.keys().next().value;

    if (oldest === undefined) break;

    cache.delete(oldest);
  }
}

export function deleteCachedListDetail(listId: number): void {
  cache.delete(listId);
}
