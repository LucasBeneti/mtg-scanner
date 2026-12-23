import React, {
  createContext,
  useContext,
  useEffect,
  useEffectEvent,
  useReducer,
  useState,
} from 'react';
import { AppState } from 'react-native';
import { useAppT } from '../i18n/useAppT';
import {
  isExpired,
  loadRate,
  type FxLoadResult,
  type FxRate,
} from '../services/fxRate';
import {
  markLegacyMigrationComplete,
  persistCachedRate,
  persistCurrency,
  readFxPreferencesSnapshot,
  readLegacyFxPreferences,
  type LegacyFxPreferences,
} from '../services/fxPreferences';
import type { Currency } from '../types/currency';
import {
  createInitialFxRateState,
  deriveFxFlags,
  fxRateReducer,
  type FxRateAction,
} from './fxRateState';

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

async function runFetchRate(
  dispatch: React.Dispatch<FxRateAction>,
  options?: { force?: boolean },
): Promise<FxRate | null> {
  dispatch({ type: 'fetchStarted' });

  let result: FxLoadResult | null = null;

  try {
    result = await loadRate(options);
  } catch (fetchError) {
    console.warn('[fx] failed to load quote', fetchError);
  }

  if (result) {
    dispatch({ type: 'fetchSettled', result });
  } else {
    dispatch({ type: 'fetchFailed' });
  }

  return result?.rate ?? null;
}

export function FxRateProvider({ children }: { children: React.ReactNode }) {
  const t = useAppT();
  const [initialPreferences] = useState(readFxPreferencesSnapshot);
  const [fxState, dispatch] = useReducer(
    fxRateReducer,
    initialPreferences,
    createInitialFxRateState,
  );
  const [currency, setCurrencyState] = useState<Currency>(
    initialPreferences.currency,
  );

  const { rate, isStale, errorKey } = fxState;
  const { isAvailable, isLoading, isRefreshing } = deriveFxFlags(fxState);

  function setCurrency(next: Currency) {
    dispatch({ type: 'clearError' });
    setCurrencyState(next);
    persistCurrency(next);

    if (next === 'BRL') {
      if (rate == null) {
        void (async () => {
          const loaded = await runFetchRate(dispatch);

          if (loaded == null) {
            setCurrencyState('USD');
          }
        })();
      } else if (isExpired(rate, Date.now())) {
        void runFetchRate(dispatch);
      }
    }
  }

  async function refresh() {
    await runFetchRate(dispatch, { force: true });
  }

  useEffect(() => {
    void (async () => {
      let currentCurrency = initialPreferences.currency;
      let currentRate = initialPreferences.rate;

      if (!initialPreferences.legacyMigrated) {
        let legacy: LegacyFxPreferences | null = null;

        try {
          legacy = await readLegacyFxPreferences();
        } catch (migrationError) {
          console.warn(
            '[fx] failed to migrate legacy FX preferences',
            migrationError,
          );
        }

        if (legacy) {
          if (!initialPreferences.hasStoredCurrency && legacy.currency) {
            currentCurrency = legacy.currency;
            setCurrencyState(legacy.currency);
            persistCurrency(legacy.currency);
          }

          if (!initialPreferences.hasStoredRate && legacy.rate) {
            currentRate = legacy.rate;
            dispatch({
              type: 'cacheRestored',
              rate: legacy.rate,
              stale: isExpired(legacy.rate, Date.now()),
            });
            void persistCachedRate(legacy.rate);
          }

          markLegacyMigrationComplete();
        }
      }

      if (currentCurrency === 'BRL' && isExpired(currentRate, Date.now())) {
        const loaded = await runFetchRate(dispatch);

        if (loaded == null && currentRate == null) {
          setCurrencyState('USD');
        }
      }
    })();
  }, [initialPreferences]);

  const onAppActive = useEffectEvent(() => {
    if (currency !== 'BRL') return;
    if (!isExpired(rate, Date.now())) return;

    void runFetchRate(dispatch);
  });

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        onAppActive();
      }
    });

    return () => subscription.remove();
  }, []);

  const dataValue: FxData = { rate, currency, setCurrency };
  const statusValue: FxStatus = {
    isAvailable,
    isLoading,
    isRefreshing,
    isStale,
    error: errorKey ? t(errorKey) : null,
    refresh,
  };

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
