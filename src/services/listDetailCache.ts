import type { ListDetail } from '../types/list';

/**
 * Cache em memória do último `ListDetail` visto por lista. Reabrir uma
 * lista já visitada na sessão pinta no primeiro frame (o efeito de foco
 * continua recarregando do SQLite e aplicando só o que mudou).
 *
 * Volátil por design: morre com o app, e o banco é a fonte da verdade.
 */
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
