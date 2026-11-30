import { ListNotFoundError } from '../services/listsRepository';
import { ScryfallError } from '../services/scryfall';
import { InvalidPriceOverrideError } from '../utils/priceOverride';
import { InvalidListNameError } from '../utils/listName';
import type { Translate } from './useAppT';

/**
 * Converte um erro da camada de serviços/utils em mensagem pronta para
 * exibição. Erros conhecidos viram a chave certa (com parâmetros); qualquer
 * outra coisa cai na chave de fallback da tela. O `error.message` em inglês
 * é apenas para logs — nunca renderizado.
 */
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

  if (error instanceof ScryfallError) {
    switch (error.code) {
      case 'NOT_FOUND':
        return t('errors.cardNotFound', {
          set: error.params.set,
          number: error.params.number,
        });
      case 'RATE_LIMITED':
        return t('errors.rateLimited');
      case 'HTTP':
        return t('errors.scryfallHttp', { status: error.params.status });
    }
  }

  if (error instanceof ListNotFoundError) {
    return t('scanner.listNotFound');
  }

  return t(fallbackKey);
}
