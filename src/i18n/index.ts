import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getLocales } from 'expo-localization';
import Storage from 'expo-sqlite/kv-store';
import enUS from './locales/en-US.json';
import ptBR from './locales/pt-BR.json';

export const SUPPORTED_LOCALES = ['en-US', 'pt-BR'] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const LOCALE_STORAGE_KEY = 'mtg-scanner.locale';

const DEFAULT_LOCALE: AppLocale = 'en-US';

export function resolveDeviceLocale(): AppLocale {
  try {
    const tag = getLocales()[0]?.languageTag ?? DEFAULT_LOCALE;
    return tag.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en-US';
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function readStoredLocaleOverride(): AppLocale | null {
  try {
    const stored = Storage.getItemSync(LOCALE_STORAGE_KEY);
    return stored === 'en-US' || stored === 'pt-BR' ? stored : null;
  } catch {
    return null;
  }
}

export function resolveActiveLocale(): AppLocale {
  return readStoredLocaleOverride() ?? resolveDeviceLocale();
}

export function initI18n(): ReturnType<typeof createInstance> {
  const instance = createInstance();

  instance.use(initReactI18next);

  void instance.init({
    resources: {
      'en-US': { translation: enUS },
      'pt-BR': { translation: ptBR },
    },
    lng: resolveActiveLocale(),
    fallbackLng: 'en-US',
    initAsync: false,
    interpolation: { escapeValue: false },
    returnNull: false,
  });

  return instance;
}

export const i18n = initI18n();
