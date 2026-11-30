import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { getLocales } from 'expo-localization';
import Storage from 'expo-sqlite/kv-store';
import enUS from './locales/en-US.json';
import ptBR from './locales/pt-BR.json';

export const SUPPORTED_LOCALES = ['en-US', 'pt-BR'] as const;

export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

/** Chave no kv-store da preferência explícita de idioma (ausente = Sistema). */
export const LOCALE_STORAGE_KEY = 'mtg-scanner.locale';

const DEFAULT_LOCALE: AppLocale = 'en-US';

/**
 * Mapeia o idioma do aparelho para um idioma suportado: qualquer variante de
 * português vira pt-BR; o resto cai em en-US. O match por prefixo cobre
 * `pt-PT`, `en-GB` e afins.
 */
export function resolveDeviceLocale(): AppLocale {
  try {
    const tag = getLocales()[0]?.languageTag ?? DEFAULT_LOCALE;
    return tag.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en-US';
  } catch {
    return DEFAULT_LOCALE;
  }
}

/** Preferência explícita salva, ou null quando o app segue o Sistema. */
export function readStoredLocaleOverride(): AppLocale | null {
  try {
    const stored = Storage.getItemSync(LOCALE_STORAGE_KEY);
    return stored === 'en-US' || stored === 'pt-BR' ? stored : null;
  } catch {
    return null;
  }
}

/**
 * Idioma efetivo: override explícito ganha; sem override, segue o aparelho.
 * Chamado de novo quando o app volta ao foreground (Android muda idioma por
 * app sem reiniciar).
 */
export function resolveActiveLocale(): AppLocale {
  return readStoredLocaleOverride() ?? resolveDeviceLocale();
}

/** Inicia o i18next já no idioma correto, antes do primeiro render. */
export function initI18n(): ReturnType<typeof createInstance> {
  const instance = createInstance();

  // Registra a instância no react-i18next: sem isso, `useTranslation()`
  // não encontra o i18next e lança NO_I18NEXT_INSTANCE.
  instance.use(initReactI18next);

  void instance.init({
    resources: {
      'en-US': { translation: enUS },
      'pt-BR': { translation: ptBR },
    },
    lng: resolveActiveLocale(),
    fallbackLng: 'en-US',
    // Recursos são inline: inicializa de forma síncrona, sem render "vazio".
    initAsync: false,
    // O React já escapa o conteúdo; escape duplicado mostraria &amp;.
    interpolation: { escapeValue: false },
    returnNull: false,
  });

  return instance;
}

export const i18n = initI18n();
