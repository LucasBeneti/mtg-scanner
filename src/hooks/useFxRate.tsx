import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { useAppT } from '../i18n/useAppT';
import {
  getCachedRate,
  isExpired,
  loadRate,
  type FxLoadResult,
  type FxRate,
} from '../services/fxRate';
import { getSetting, setSetting } from '../services/settingsRepository';
import type { Currency } from '../types/currency';

export const CURRENCY_SETTING_KEY = 'fx:display-currency';

interface FxData {
  rate: FxRate | null;
  currency: Currency;
  setCurrency: (currency: Currency) => void;
}

interface FxStatus {
  isAvailable: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
  isStale: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export interface FxRateContextValue extends FxData, FxStatus {}

const FxDataContext = createContext<FxData | null>(null);
const FxStatusContext = createContext<FxStatus | null>(null);

export function FxRateProvider({ children }: { children: React.ReactNode }) {
  const t = useAppT();
  const [rate, setRate] = useState<FxRate | null>(null);
  const [currency, setCurrencyState] = useState<Currency>('USD');
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorKey, setErrorKey] = useState<'errors.loadRate' | null>(null);
  const [isStale, setIsStale] = useState(false);

  const rateRef = useRef<FxRate | null>(null);
  const currencyRef = useRef<Currency>('USD');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyCurrency = useCallback((next: Currency, persist = true) => {
    currencyRef.current = next;
    setCurrencyState(next);

    if (persist) {
      void setSetting(CURRENCY_SETTING_KEY, next).catch((saveError) =>
        console.warn('[fx] failed to save currency', saveError),
      );
    }
  }, []);

  const fetchRate = useCallback(
    async (options?: { force?: boolean }): Promise<FxRate | null> => {
      setIsRefreshing(true);
      if (rateRef.current == null) setIsLoading(true);

      let result: FxLoadResult | null = null;

      try {
        result = await loadRate(options);
      } catch (fetchError) {
        console.warn('[fx] failed to load quote', fetchError);
      }

      if (mountedRef.current) {
        if (result?.rate) {
          rateRef.current = result.rate;
          setRate(result.rate);
          setIsStale(result.stale);
          setErrorKey(result.failed ? 'errors.loadRate' : null);
        } else {
          setIsStale(true);
          setErrorKey('errors.loadRate');
        }

        setIsRefreshing(false);
        setIsLoading(false);
      }

      return result?.rate ?? null;
    },
    [],
  );

  useEffect(() => {
    let active = true;

    void (async () => {
      try {
        const [storedCurrency, cachedRate] = await Promise.all([
          getSetting<Currency>(CURRENCY_SETTING_KEY),
          getCachedRate(),
        ]);

        if (!active) return;

        const initialCurrency: Currency =
          storedCurrency === 'BRL' ? 'BRL' : 'USD';
        applyCurrency(initialCurrency, false);

        if (cachedRate) {
          rateRef.current = cachedRate;
          setRate(cachedRate);
          setIsStale(isExpired(cachedRate, Date.now()));
        }

        if (initialCurrency === 'BRL' && isExpired(cachedRate, Date.now())) {
          const loaded = await fetchRate();

          if (!active) return;

          if (loaded == null && cachedRate == null) {
            applyCurrency('USD', false);
          }
        }
      } catch (bootError) {
        console.warn('[fx] failed to initialize quote', bootError);

        if (active) {
          applyCurrency('USD', false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [applyCurrency, fetchRate]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      if (currencyRef.current !== 'BRL') return;
      if (!isExpired(rateRef.current, Date.now())) return;

      void fetchRate();
    });

    return () => subscription.remove();
  }, [fetchRate]);

  const setCurrency = useCallback(
    (next: Currency) => {
      setErrorKey(null);
      applyCurrency(next);

      if (next === 'BRL') {
        if (rateRef.current == null) {
          void (async () => {
            const loaded = await fetchRate();

            if (!mountedRef.current) return;

            if (loaded == null) {
              applyCurrency('USD', false);
            }
          })();
        } else if (isExpired(rateRef.current, Date.now())) {
          void fetchRate();
        }
      }
    },
    [applyCurrency, fetchRate],
  );

  const refresh = useCallback(async () => {
    await fetchRate({ force: true });
  }, [fetchRate]);

  const dataValue = useMemo<FxData>(
    () => ({ rate, currency, setCurrency }),
    [rate, currency, setCurrency],
  );

  const statusValue = useMemo<FxStatus>(
    () => ({
      isAvailable: rate != null,
      isLoading,
      isRefreshing,
      isStale,
      error: errorKey ? t(errorKey) : null,
      refresh,
    }),
    [errorKey, isLoading, isRefreshing, isStale, rate, refresh, t],
  );

  return (
    <FxDataContext.Provider value={dataValue}>
      <FxStatusContext.Provider value={statusValue}>
        {children}
      </FxStatusContext.Provider>
    </FxDataContext.Provider>
  );
}

export function useFxData(): FxData {
  const context = useContext(FxDataContext);

  if (!context) {
    throw new Error('useFxData deve ser usado dentro de <FxRateProvider>');
  }

  return context;
}

export function useFxStatus(): FxStatus {
  const context = useContext(FxStatusContext);

  if (!context) {
    throw new Error('useFxStatus deve ser usado dentro de <FxRateProvider>');
  }

  return context;
}

export function useFxRate(): FxRateContextValue {
  const data = useFxData();
  const status = useFxStatus();

  return { ...data, ...status };
}
