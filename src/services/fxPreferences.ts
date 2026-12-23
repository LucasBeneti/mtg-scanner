import Storage from 'expo-sqlite/kv-store';
import type { Currency } from '../types/currency';
import { isExpired, type FxRate } from './fxRatePolicy';
import {
  isFxRate,
  parseCachedRateJson,
  parseDisplayCurrency,
  serializeFxRate,
} from './fxPreferencesCodec';
import { getSetting } from './settingsRepository';

export const FX_CURRENCY_KEY = 'fx:display-currency';
export const FX_RATE_KEY = 'fx:usd-brl';
const FX_LEGACY_MIGRATION_KEY = 'fx:legacy-migration-v1';

export interface FxPreferencesSnapshot {
  currency: Currency;
  rate: FxRate | null;
  hasStoredCurrency: boolean;
  hasStoredRate: boolean;
  rateStale: boolean;
  legacyMigrated: boolean;
}

export interface LegacyFxPreferences {
  currency: Currency | null;
  rate: FxRate | null;
}

function readStorageValue(key: string, label: string): string | null {
  try {
    return Storage.getItemSync(key);
  } catch (error) {
    console.warn(`[fx] failed to read ${label}`, error);
    return null;
  }
}

export function readFxPreferencesSnapshot(): FxPreferencesSnapshot {
  const storedCurrency = parseDisplayCurrency(
    readStorageValue(FX_CURRENCY_KEY, 'stored currency'),
  );
  const storedRate = parseCachedRateJson(
    readStorageValue(FX_RATE_KEY, 'cached quote'),
  );

  return {
    currency: storedCurrency ?? 'USD',
    rate: storedRate,
    hasStoredCurrency: storedCurrency != null,
    hasStoredRate: storedRate != null,
    rateStale: storedRate != null && isExpired(storedRate, Date.now()),
    legacyMigrated:
      readStorageValue(FX_LEGACY_MIGRATION_KEY, 'migration state') === '1',
  };
}

export function readStoredCurrency(): Currency {
  return (
    parseDisplayCurrency(
      readStorageValue(FX_CURRENCY_KEY, 'stored currency'),
    ) ?? 'USD'
  );
}

export function readCachedRate(): FxRate | null {
  return parseCachedRateJson(readStorageValue(FX_RATE_KEY, 'cached quote'));
}

export function persistCurrency(currency: Currency): void {
  void Storage.setItem(FX_CURRENCY_KEY, currency).catch((saveError) => {
    console.warn('[fx] failed to save currency', saveError);
  });
}

export async function persistCachedRate(rate: FxRate): Promise<void> {
  try {
    await Storage.setItem(FX_RATE_KEY, serializeFxRate(rate));
  } catch (saveError) {
    console.warn('[fx] failed to save quote', saveError);
  }
}

export function markLegacyMigrationComplete(): void {
  void Storage.setItem(FX_LEGACY_MIGRATION_KEY, '1').catch((saveError) => {
    console.warn('[fx] failed to mark legacy migration complete', saveError);
  });
}

export async function readLegacyFxPreferences(): Promise<LegacyFxPreferences> {
  const [storedCurrency, storedRate] = await Promise.all([
    getSetting<unknown>(FX_CURRENCY_KEY),
    getSetting<unknown>(FX_RATE_KEY),
  ]);

  return {
    currency: parseDisplayCurrency(storedCurrency),
    rate: isFxRate(storedRate) ? storedRate : null,
  };
}
