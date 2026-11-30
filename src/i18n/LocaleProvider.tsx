import Storage from 'expo-sqlite/kv-store';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import {
  i18n,
  LOCALE_STORAGE_KEY,
  readStoredLocaleOverride,
  resolveDeviceLocale,
  type AppLocale,
} from './index';

interface LocaleContextValue {
  /** Idioma efetivo em uso (override explícito ou o do aparelho). */
  locale: AppLocale;
  /** Override explícito; null = seguir o Sistema. */
  override: AppLocale | null;
  setOverride: (next: AppLocale | null) => void;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [override, setOverrideState] = useState<AppLocale | null>(
    readStoredLocaleOverride,
  );
  const [deviceLocale, setDeviceLocale] =
    useState<AppLocale>(resolveDeviceLocale);

  const locale = override ?? deviceLocale;

  // Usa a instância diretamente (não o hook): o provider precisa funcionar
  // mesmo antes de qualquer componente consumir useTranslation.
  useEffect(() => {
    if (i18n.language !== locale) {
      void i18n.changeLanguage(locale).catch(() => undefined);
    }
  }, [locale]);

  const setOverride = useCallback((next: AppLocale | null) => {
    setOverrideState(next);

    if (next == null) {
      Storage.removeItem(LOCALE_STORAGE_KEY).catch(() => undefined);
      return;
    }

    Storage.setItem(LOCALE_STORAGE_KEY, next).catch(() => undefined);
  }, []);

  // Sem override explícito, o app segue o aparelho: o Android permite mudar o
  // idioma por app sem reiniciar, então re-resolve ao voltar ao foreground.
  useEffect(() => {
    if (override != null) {
      return;
    }

    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;

      const next = resolveDeviceLocale();
      setDeviceLocale((current) => (current === next ? current : next));
    });

    return () => subscription.remove();
  }, [override]);

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, override, setOverride }),
    [locale, override, setOverride],
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  const value = useContext(LocaleContext);

  if (!value) {
    throw new Error('useLocale must be used inside LocaleProvider');
  }

  return value;
}
