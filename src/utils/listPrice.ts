import type { CardListItem, ListDetail } from '../types/list';

type PriceFields = Pick<
  CardListItem,
  'priceOverrideUsdCents' | 'currentPriceUsdCents' | 'entryPriceUsdCents'
>;

/**
 * Preço unitário que vale para o item: o override manual vence a cotação
 * atual, que por sua vez vence o preço de entrada congelado.
 */
export function getEffectiveUnitPriceUsdCents(
  item: PriceFields,
): number | null {
  return (
    item.priceOverrideUsdCents ??
    item.currentPriceUsdCents ??
    item.entryPriceUsdCents
  );
}

export type EffectivePriceSource = 'manual' | 'current' | 'entry' | 'none';

export function getEffectiveUnitPriceSource(
  item: PriceFields,
): EffectivePriceSource {
  if (item.priceOverrideUsdCents != null) return 'manual';
  if (item.currentPriceUsdCents != null) return 'current';
  if (item.entryPriceUsdCents != null) return 'entry';

  return 'none';
}

/** Totais agregados da lista: contagem de cópias e valor estimado em USD. */
export function calculateListTotals(items: CardListItem[]): {
  cardCount: number;
  estimatedValueUsdCents: number;
} {
  return items.reduce(
    (totals, item) => {
      const unitPrice = getEffectiveUnitPriceUsdCents(item);
      const value = unitPrice == null ? 0 : unitPrice * item.quantity;

      return {
        cardCount: totals.cardCount + item.quantity,
        estimatedValueUsdCents: totals.estimatedValueUsdCents + value,
      };
    },
    { cardCount: 0, estimatedValueUsdCents: 0 },
  );
}

/**
 * Compara snapshot campo a campo; arrays (`finishes`) são comparados
 * elemento a elemento, porque o JSON re-parseado gera novas referências.
 */
function snapshotsEqual(
  a: CardListItem['snapshot'],
  b: CardListItem['snapshot'],
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);

  if (keysA.length !== keysB.length) return false;

  for (const key of keysA) {
    const valueA = (a as unknown as Record<string, unknown>)[key];
    const valueB = (b as unknown as Record<string, unknown>)[key];

    if (Array.isArray(valueA) || Array.isArray(valueB)) {
      if (
        !Array.isArray(valueA) ||
        !Array.isArray(valueB) ||
        valueA.length !== valueB.length
      ) {
        return false;
      }

      for (let index = 0; index < valueA.length; index += 1) {
        if (valueA[index] !== valueB[index]) return false;
      }
    } else if (valueA !== valueB) {
      return false;
    }
  }

  return true;
}

function listItemsEqual(a: CardListItem, b: CardListItem): boolean {
  return (
    a.id === b.id &&
    a.listId === b.listId &&
    a.cardId === b.cardId &&
    a.setCode === b.setCode &&
    a.collectorNumber === b.collectorNumber &&
    a.finish === b.finish &&
    a.quantity === b.quantity &&
    a.entryPriceUsdCents === b.entryPriceUsdCents &&
    a.lastAddedAt === b.lastAddedAt &&
    a.currentPriceUsdCents === b.currentPriceUsdCents &&
    a.priceUpdatedAt === b.priceUpdatedAt &&
    a.priceOverrideUsdCents === b.priceOverrideUsdCents &&
    a.priceOverrideNote === b.priceOverrideNote &&
    a.priceOverrideUpdatedAt === b.priceOverrideUpdatedAt &&
    a.createdAt === b.createdAt &&
    snapshotsEqual(a.snapshot, b.snapshot)
  );
}

/** Igualdade estrutural de dois `ListDetail`, usada para pular o
 * `setDetail` quando um reload traz exatamente os mesmos dados (a nova
 * identidade de objetos re-renderizaria a lista inteira à toa).
 *
 * `lastAccessedAt` fica fora da comparação de propósito: ele muda a cada
 * abertura da lista (`touchListAccess`) sem afetar nada exibido aqui, e
 * incluí-lo anularia a otimização em cada refoco.
 */
export function listDetailsEqual(a: ListDetail, b: ListDetail): boolean {
  if (a === b) return true;

  if (
    a.id !== b.id ||
    a.name !== b.name ||
    a.createdAt !== b.createdAt ||
    a.lastRefreshedAt !== b.lastRefreshedAt ||
    a.cardCount !== b.cardCount ||
    a.estimatedValueUsdCents !== b.estimatedValueUsdCents ||
    a.items.length !== b.items.length
  ) {
    return false;
  }

  // A ordem importa: o SQL ordena por last_added_at DESC, id DESC.
  for (let index = 0; index < a.items.length; index += 1) {
    if (!listItemsEqual(a.items[index], b.items[index])) return false;
  }

  return true;
}
