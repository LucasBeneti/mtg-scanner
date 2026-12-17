# Error keys in state instead of translated strings

Load errors are stored as translation keys (`'errors.loadRate'`, `'errors.loadList'`, `'errors.loadLists'`, `'scanner.listNotFound'`, `'errors.loadListScan'`) and translated at render time. The public hook contracts are unchanged: `error` is still a `string | null`, but it is derived from the key with `t(errorKey)` on every render.

## Why

Each `useAppT()` call returns a `t` bound to the active language, so `t` changes identity on every language switch. Keeping translated strings in state and reading `t` inside effects and fetch callbacks put that language-dependent identity into their dependency arrays:

- `FxRateProvider`'s `fetchRate` depended on `t`, which made the boot effect re-run (re-reading settings, cached rate, and possibly refetching the rate) and re-subscribed the `AppState` listener on every language change.
- `useListDetail` / `useListSummaries` focus effects and `ScannerScreen`'s active-list focus effect depended on `t`, causing SQLite reads and `touchListAccess` writes on every language switch.
- Errors already on screen stayed in the previous language because they were stored as translated strings.

Storing the key fixes both the effect cascades and retranslation: effects only reference stable functions/state, and existing errors update when the component re-renders in the new language.

Transient strings in `ScannerScreen` that are produced by event handlers (`shotError`, `scryfallError`) remain event-time translated strings; they are not in effect dependencies and are replaced by the next action.

## Consequences

- Switching language in Preferences produces no FX boot/refetch and no list reload; only UI translation updates.
- Existing error messages retranslate while visible.
- Hooks keep their previous API (`error: string | null`), so screens and components are untouched beyond `ScannerScreen`'s `listModeError` key state.
- `t` keeps changing identity with the language on purpose. Memos/caches that derive translated values must depend on `t` (or `locale`) so the React Compiler/manual memoization invalidates them on language change.

## Alternatives considered

- **Make `useAppT` return a stable `t`** (plus locale-keyed memo dependencies): removes `t` from effect dependencies globally, but a stable translation function can make React Compiler / manual memoization keep stale translated strings unless every cache also includes `locale`. Rejected in favor of key state.
- **`useEffectEvent` / `useLatest` ref for reading the latest `t` inside effects**: preserves effect stability but still stores translated strings in state and adds machinery for a small set of error messages.
- **Leave translated strings in state and only remove `t` from effect deps using the global `i18n.t`**: fixes the cascades but existing errors remain stuck in the old language.

## React Compiler baseline

Manual memoization is not added where the React Compiler already covers a component (for example the `ListItemDetailModal` image source or `ListDetailScreen` FlatList props). The compiler bails out on functions containing unsupported `try/finally` statements and on refs accessed during render, so those specific files still need explicit fixes where called out.
