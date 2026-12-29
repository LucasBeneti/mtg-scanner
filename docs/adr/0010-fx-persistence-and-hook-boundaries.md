# FX persistence and hook boundaries

The display currency and cached USD→BRL rate now live in `expo-sqlite/kv-store` and are read synchronously during the first render, matching the existing preference storage for theme, locale, and haptics. Existing installs are migrated once from the old async `settings` table rows (`fx:display-currency`, `fx:usd-brl`) by a provider mount effect that copies values into kv-store and marks `fx:legacy-migration-v1` complete; fresh installs skip the legacy read on later launches.

The merged `useFxRate()` hook is removed in favor of explicit narrow subscriptions: `useFxData()` for rate, currency, and currency changes, and `useFxStatus()` for availability, loading, staleness, error, and refresh. React Compiler memoizes context values, but it cannot stop a component from re-rendering when a context it subscribes to changes; `PriceOverrideModal` now consumes only data, while `ListHeader` opts into both.

## Consequences

- The provider state is a pure reducer (`src/hooks/fxRateState.ts`) for `{ rate, isFetching, isStale, errorKey }`; `isAvailable`, `isLoading`, and `isRefreshing` are derived at render. `isStale` remains in state because `react-hooks/purity` rejects `Date.now()` during render; freshness is captured at the initial snapshot and at load settlement.
- The `AppState` listener uses `useEffectEvent` to read the latest currency and rate without refs or resubscribing. Manual `useMemo`/`useCallback` and mirror refs are gone. `loadRate` returns a structured `FxLoadResult` that reports failed fallbacks truthfully, even when a cached rate is still available (the UI continues to hide the error while a rate exists).
- The provider avoids conditionals inside `try/catch` so React Compiler can compile it; the legacy read wraps only its assignment in `try/catch` and processes the result outside.
- Follow-ups: surface refresh failures in the UI when a cached rate exists, update `isStale` while the app stays foregrounded across the freshness boundary, and remove the legacy settings fallback plus the unused `settingsRepository`/settings table path after one release.
