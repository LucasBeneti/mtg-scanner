import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { i18n } from './index';

export type Translate = (key: string, vars?: Record<string, unknown>) => string;

export function useAppT(): Translate {
  const { t } = useTranslation(undefined, { i18n });

  return useCallback(
    (key, vars) => (t as unknown as Translate)(key, vars) as string,
    [t],
  );
}
