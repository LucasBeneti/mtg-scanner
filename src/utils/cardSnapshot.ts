import type { ScryfallCard } from '../types/card';
import type { CardFinish, CardListSnapshot } from '../types/list';

/**
 * Normaliza os acabamentos da Scryfall para o vocabulário do app.
 * A Scryfall usa "nonfoil"; o app usa "normal".
 */
export function getAvailableFinishes(card: ScryfallCard): CardFinish[] {
  const finishes = card.finishes ?? [];

  return finishes.map((finish) => (finish === 'nonfoil' ? 'normal' : finish));
}

export function getCardImageUriNormal(card: ScryfallCard): string | null {
  return (
    card.image_uris?.normal ?? card.card_faces?.[0]?.image_uris?.normal ?? null
  );
}

export function getCardImageUriLarge(card: ScryfallCard): string | null {
  return (
    card.image_uris?.large ??
    card.card_faces?.[0]?.image_uris?.large ??
    getCardImageUriNormal(card)
  );
}

export function buildCardSnapshot(card: ScryfallCard): CardListSnapshot {
  return {
    id: card.id,
    name: card.name,
    printedName: card.printed_name,
    setCode: card.set,
    setName: card.set_name,
    collectorNumber: card.collector_number,
    rarity: card.rarity,
    typeLine: card.type_line,
    imageUriNormal: getCardImageUriNormal(card),
    imageUriLarge: getCardImageUriLarge(card),
    finishes: getAvailableFinishes(card),
  };
}

export interface SnapshotImageUris {
  normal: string | null;
  large: string | null;
}

export function withSnapshotImageUris(
  rawSnapshot: string,
  images: SnapshotImageUris,
): string {
  let snapshot: CardListSnapshot;

  try {
    const parsed: unknown = JSON.parse(rawSnapshot);

    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return rawSnapshot;
    }

    snapshot = parsed as CardListSnapshot;
  } catch {
    return rawSnapshot;
  }

  const currentNormal = snapshot.imageUriNormal ?? null;
  const currentLarge = snapshot.imageUriLarge ?? null;
  const nextNormal = images.normal ?? currentNormal;
  const nextLarge = images.large ?? currentLarge;

  if (nextNormal === currentNormal && nextLarge === currentLarge) {
    return rawSnapshot;
  }

  return JSON.stringify({
    ...snapshot,
    imageUriNormal: nextNormal,
    imageUriLarge: nextLarge,
  });
}
