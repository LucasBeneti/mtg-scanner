import type { ScryfallCard } from '../types/card';
import {
  LookupTransportError,
  type CardRef,
  type ScryfallGateway,
} from './scanResolution';
import {
  SCRYFALL_BASE_URL,
  SCRYFALL_HEADERS,
  waitForRateLimit,
} from './scryfallTransport';

interface ScryfallCollectionResponse {
  data?: ScryfallCard[];
}

function failureForStatus(status: number): LookupTransportError {
  if (status === 429) {
    return new LookupTransportError('rate_limited', status);
  }

  return new LookupTransportError('http_error', status);
}

async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new LookupTransportError('network');
  }
}

async function readJson<T>(response: Response): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    throw new LookupTransportError('network');
  }
}

async function bySetAndNumber(ref: CardRef): Promise<ScryfallCard | null> {
  await waitForRateLimit();

  const url = `${SCRYFALL_BASE_URL}/cards/${encodeURIComponent(
    ref.setCode,
  )}/${encodeURIComponent(ref.collectorNumber)}`;
  const response = await send(url, {
    method: 'GET',
    headers: SCRYFALL_HEADERS,
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw failureForStatus(response.status);
  }

  return readJson<ScryfallCard>(response);
}

async function byNameInSet(
  exactName: string,
  setCode: string,
): Promise<ScryfallCard | null> {
  await waitForRateLimit();

  const url = `${SCRYFALL_BASE_URL}/cards/named?exact=${encodeURIComponent(
    exactName,
  )}&set=${encodeURIComponent(setCode)}`;
  const response = await send(url, {
    method: 'GET',
    headers: SCRYFALL_HEADERS,
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw failureForStatus(response.status);
  }

  return readJson<ScryfallCard>(response);
}

async function collection(
  identifiers: readonly CardRef[],
): Promise<readonly ScryfallCard[]> {
  await waitForRateLimit();

  const response = await send(`${SCRYFALL_BASE_URL}/cards/collection`, {
    method: 'POST',
    headers: { ...SCRYFALL_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifiers: identifiers.map((ref) => ({
        set: ref.setCode,
        collector_number: ref.collectorNumber,
      })),
    }),
  });

  if (!response.ok) {
    throw failureForStatus(response.status);
  }

  const payload = await readJson<ScryfallCollectionResponse>(response);

  return payload.data ?? [];
}

export const scryfallGateway: ScryfallGateway = {
  bySetAndNumber,
  byNameInSet,
  collection,
};
