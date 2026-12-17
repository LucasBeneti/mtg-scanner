import type { ImageURISource } from 'react-native';
import type { ScryfallCard } from '../types/card';
import { setCachedCard } from './cardCache';
import {
  SCRYFALL_BASE_URL,
  SCRYFALL_HEADERS,
  SCRYFALL_USER_AGENT,
  waitForRateLimit,
} from './scryfallTransport';

export interface CollectionFetchResult {
  cards: ScryfallCard[];
  notFoundIds: string[];
  failedIds: string[];
}

export interface CollectionFetchOptions {
  onProgress?: (processed: number, total: number) => void;
}

interface ScryfallCollectionResponse {
  data: ScryfallCard[];
  not_found?: { id?: string }[];
}

const COLLECTION_BATCH_SIZE = 75;

/**
 * Busca os dados atuais de várias cartas pelo endpoint de coleção da Scryfall.
 * O endpoint aceita até 75 identificadores por request; listas maiores são
 * divididas em lotes. Falhas de um lote não impedem os demais.
 */
export async function fetchCardsByCollection(
  cardIds: string[],
  options: CollectionFetchOptions = {},
): Promise<CollectionFetchResult> {
  const uniqueIds = Array.from(new Set(cardIds));
  const result: CollectionFetchResult = {
    cards: [],
    notFoundIds: [],
    failedIds: [],
  };

  if (uniqueIds.length === 0) {
    return result;
  }

  let processed = 0;

  for (
    let index = 0;
    index < uniqueIds.length;
    index += COLLECTION_BATCH_SIZE
  ) {
    const batch = uniqueIds.slice(index, index + COLLECTION_BATCH_SIZE);

    await waitForRateLimit();

    try {
      const response = await fetch(`${SCRYFALL_BASE_URL}/cards/collection`, {
        method: 'POST',
        headers: {
          ...SCRYFALL_HEADERS,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          identifiers: batch.map((id) => ({ id })),
        }),
      });

      if (!response.ok) {
        result.failedIds.push(...batch);
      } else {
        const payload = (await response.json()) as ScryfallCollectionResponse;

        result.cards.push(...payload.data);

        for (const missing of payload.not_found ?? []) {
          if (missing.id) {
            result.notFoundIds.push(missing.id);
          }
        }

        for (const card of payload.data) {
          await setCachedCard(card.set, card.collector_number, card);
        }
      }
    } catch (error) {
      console.warn('[scryfall] falha no lote da coleção', error);
      result.failedIds.push(...batch);
    } finally {
      processed += batch.length;
      options.onProgress?.(processed, uniqueIds.length);
    }
  }

  return result;
}

/**
 * Monta o source do <Image> já com o User-Agent exigido pelo CDN da Scryfall.
 * O CDN rejeita UAs padrão de biblioteca (ex: okhttp/4.9.2) com HTTP 400.
 */
export function getCardImageSourceFromUri(
  uri: string | null,
): ImageURISource | null {
  if (!uri) {
    return null;
  }

  return {
    uri,
    headers: { 'User-Agent': SCRYFALL_USER_AGENT },
  };
}

export function getCardImageSource(card: ScryfallCard): ImageURISource | null {
  const uri =
    card.image_uris?.normal ?? card.card_faces?.[0]?.image_uris?.normal ?? null;

  return getCardImageSourceFromUri(uri);
}
