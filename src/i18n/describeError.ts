import { ListNotFoundError } from '../services/listsRepository';
import type { CardRef, LookupProblem } from '../services/scanResolution';
import { InvalidPriceOverrideError } from '../utils/priceOverride';
import { InvalidListNameError } from '../utils/listName';
import type { Translate } from './useAppT';

export function describeError(
  error: unknown,
  t: Translate,
  fallbackKey: string,
): string {
  if (error instanceof InvalidListNameError) {
    return error.code === 'EMPTY'
      ? t('errors.listNameEmpty')
      : t('errors.listNameTooLong', { max: error.params.max });
  }

  if (error instanceof InvalidPriceOverrideError) {
    switch (error.code) {
      case 'EMPTY':
        return t('errors.priceEmpty');
      case 'INVALID':
        return t('errors.priceInvalid');
      case 'NEGATIVE':
        return t('errors.priceNegative');
      case 'RATE_UNAVAILABLE':
        return t('errors.rateUnavailable');
      case 'NOTE_TOO_LONG':
        return t('errors.noteTooLong', { max: error.params.max });
      case 'ABOVE_LIMIT':
        return t('errors.priceAboveLimit');
    }
  }

  if (error instanceof ListNotFoundError) {
    return t('scanner.listNotFound');
  }

  return t(fallbackKey);
}

export interface LookupFailureLike {
  problem: LookupProblem;
  httpStatus: number | null;
  reading: CardRef | null;
}

export function describeLookupFailure(
  failure: LookupFailureLike,
  t: Translate,
): string {
  switch (failure.problem) {
    case 'not_found':
      return t('errors.cardNotFound', {
        set: failure.reading?.setCode.toUpperCase() ?? '',
        number: failure.reading?.collectorNumber ?? '',
      });
    case 'rate_limited':
      return t('errors.rateLimited');
    case 'http_error':
      return t('errors.scryfallHttp', { status: failure.httpStatus ?? 0 });
    case 'network':
      return t('errors.network');
  }
}
