export const FX_TTL_MS = 24 * 60 * 60 * 1000;

export type FxSource = 'frankfurter' | 'awesomeapi';

export interface FxRate {
  rateMicros: number;
  rateDate: string | null;
  fetchedAt: number;
  source: FxSource;
}

export type FxOrigin = 'network' | 'cache' | 'none';

export interface FxLoadResult {
  rate: FxRate | null;
  origin: FxOrigin;
  failed: boolean;
  stale: boolean;
}

export function isExpired(rate: FxRate | null, now: number): boolean {
  return rate == null || now - rate.fetchedAt >= FX_TTL_MS;
}

export function shouldUseCachedRate(
  cached: FxRate | null,
  options: { force?: boolean; now: number },
): cached is FxRate {
  if (options.force || cached == null) {
    return false;
  }

  return !isExpired(cached, options.now);
}

export function createLoadResult(input: {
  rate: FxRate | null;
  origin: FxOrigin;
  failed: boolean;
  now: number;
}): FxLoadResult {
  return {
    rate: input.rate,
    origin: input.origin,
    failed: input.failed,
    stale: isExpired(input.rate, input.now),
  };
}
