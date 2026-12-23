import type { FxLoadResult, FxRate } from '../services/fxRatePolicy';

export type FxErrorKey = 'errors.loadRate';

export interface FxRateState {
  rate: FxRate | null;
  isFetching: boolean;
  isStale: boolean;
  errorKey: FxErrorKey | null;
}

export type FxRateAction =
  | { type: 'fetchStarted' }
  | { type: 'fetchSettled'; result: FxLoadResult }
  | { type: 'fetchFailed' }
  | { type: 'clearError' }
  | { type: 'cacheRestored'; rate: FxRate; stale: boolean };

export interface FxDerivedFlags {
  isAvailable: boolean;
  isLoading: boolean;
  isRefreshing: boolean;
}

export function createInitialFxRateState(input: {
  rate: FxRate | null;
  rateStale: boolean;
}): FxRateState {
  return {
    rate: input.rate,
    isFetching: false,
    isStale: input.rateStale,
    errorKey: null,
  };
}

export function fxRateReducer(
  state: FxRateState,
  action: FxRateAction,
): FxRateState {
  switch (action.type) {
    case 'fetchStarted':
      return state.isFetching ? state : { ...state, isFetching: true };

    case 'fetchSettled': {
      const { result } = action;

      if (result.rate == null) {
        return {
          ...state,
          isFetching: false,
          isStale: true,
          errorKey: 'errors.loadRate',
        };
      }

      return {
        rate: result.rate,
        isFetching: false,
        isStale: result.stale,
        errorKey: result.failed ? 'errors.loadRate' : null,
      };
    }

    case 'fetchFailed':
      return {
        ...state,
        isFetching: false,
        isStale: true,
        errorKey: 'errors.loadRate',
      };

    case 'clearError':
      return state.errorKey == null ? state : { ...state, errorKey: null };

    case 'cacheRestored':
      return {
        ...state,
        rate: action.rate,
        isStale: action.stale,
      };
  }
}

export function deriveFxFlags(state: FxRateState): FxDerivedFlags {
  return {
    isAvailable: state.rate != null,
    isLoading: state.isFetching && state.rate == null,
    isRefreshing: state.isFetching,
  };
}
