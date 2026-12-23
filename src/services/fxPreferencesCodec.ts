import type { Currency } from '../types/currency';
import type { FxRate, FxSource } from './fxRatePolicy';

export function parseDisplayCurrency(value: unknown): Currency | null {
  return value === 'USD' || value === 'BRL' ? value : null;
}

function isFxSource(value: unknown): value is FxSource {
  return value === 'frankfurter' || value === 'awesomeapi';
}

export function isFxRate(value: unknown): value is FxRate {
  if (value == null || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<FxRate>;

  return (
    typeof candidate.rateMicros === 'number' &&
    Number.isFinite(candidate.rateMicros) &&
    candidate.rateMicros > 0 &&
    (candidate.rateDate === null || typeof candidate.rateDate === 'string') &&
    typeof candidate.fetchedAt === 'number' &&
    Number.isFinite(candidate.fetchedAt) &&
    isFxSource(candidate.source)
  );
}

export function parseCachedRateJson(
  raw: string | null | undefined,
): FxRate | null {
  if (raw == null) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    return isFxRate(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function serializeFxRate(rate: FxRate): string {
  return JSON.stringify(rate);
}
