import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { i18n } from './index';

/**
 * Assinatura solta de tradução: chave string + variáveis opcionais.
 *
 * O `t` do i18next com recursos tipados só aceita chaves literais, o que
 * quebra chaves dinâmicas (`scanner.hint.${reason}`) e helpers como
 * `describeError`. O wrapper faz o cast uma única vez, aqui.
 */
export type Translate = (key: string, vars?: Record<string, unknown>) => string;

export function useAppT(): Translate {
  // Instância explícita: não depende do registro global do react-i18next.
  const { t } = useTranslation(undefined, { i18n });

  return useCallback(
    (key, vars) => (t as unknown as Translate)(key, vars) as string,
    [t],
  );
}
