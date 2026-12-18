# Optimistic quantity updates and list detail data flow

A list item's quantity (+/−) is edited with optimistic updates: the local patch
replaces only the touched item and recalculates totals immediately, while the
SQLite write runs in parallel. If the write fails, a full detail reload reverts
the state and the error message appears in the header — the database wins, the
UI never lies for more than one cycle.

The row's pending indicator (reduced opacity, spinner replacing the remove
button, and the global lock that prevented taps on any row during a write) no
longer exists. With the number updating instantly, the indicator would only
flash for milliseconds and the global lock would eliminate the benefit of rapid
taps; feedback comes from the number itself, the existing quantity pulse, and
the − button naturally disabled at quantity 1.

List recency (`lists.last_accessed_at`, which orders the home screen) is now
written once per opening, in the focus effect. Neither reload nor quantity taps
write to that field: “last accessed” once again means the last list opened, not
the last one with a stepper tap.

## Consequences

- Tapping +/− costs a single write to `list_items` (no more `UPDATE lists` per
  tap nor a full reload of all rows).
- Row callbacks receive the whole `CardListItem` and stay stable for the
  screen's lifetime; with `ListItemRow`'s `React.memo`, only the row that
  actually changed re-renders.
- Focus returning without changes (e.g., opening the scanner and coming back
  without scanning) does not replace the list state: structural comparison
  (`listDetailsEqual`, in `utils/listPrice`) deliberately ignores
  `lastAccessedAt` and avoids swapping the identity of all objects.
- The header (`ListHeader`) is memoized and owns the full “Refresh prices” flow
  (state, progress, and execution): each Scryfall progress tick re-renders only
  the header, not the list.
- Modals live in a single reducer state on the screen
  (`src/reducers/listModalReducer.tsx`, `useReducer` over the discriminated
  `ListModal` union), rendered by the stateless `ListModals` host; at most one
  modal is open at a time and hand-offs (detail → edit price → remove override)
  are dispatched actions instead of separate boolean flags that must stay in
  sync.
- The FX context is split into data (`rate`, `currency`, `setCurrency`) and
  status (flags/error/refresh): rows consume only data via `useMoney` and do not
  re-render when the rate spinner toggles.
- In lists with hundreds of items, `initialNumToRender` and
  `maxToRenderPerBatch` reduce initial mount cost; `windowSize` and
  `removeClippedSubviews` are left until measured on a real device.
- A quantity write failure shows `errors.updateQuantity` and reloads the detail
  from the database — a rare, self-healing path.
- Without the UI lock, database transactions are serialized in the data layer
  (`src/db/transactionQueue.ts`, applied in `getDatabase`): expo-sqlite's
  `withTransactionAsync` is not re-entrant, and concurrent transactions on the
  same connection corrupt each other's BEGIN/COMMIT pair (nested BEGIN +
  ROLLBACK that ends the other transaction). It was the cause of the “could not
  update quantity” error on rapid taps.

## Alternatives considered

- **Await the write before updating the UI (await-then-patch)**: simpler, no
  rollback, but keeps the perceived tap delay and the button stuck during the
  write; local SQLite is fast, yet the optimistic patch is even cheaper.
- **Rollback by inverse patch** (quantity ∓1 + local recalculation): avoids the
  reload, but assumes the local model mirrors the database — exactly the
  assumption that just failed; the reload also covers unforeseen states (item
  deleted by another flow, for example).
- **Keep a per-row pending indicator, without the global lock**: would preserve
  some sense of “saving”, but with millisecond writes it becomes imperceptible
  flicker and extra state on every row.
- **Migration with an `updated_at` column to skip the refocus reload**: would
  skip the entire read, but every writer (add, remove, ±, override, rename,
  price refresh) would need to maintain the column; any oversight would become a
  stale-UI bug. Structural comparison solves the real problem (needless
  re-renders) without a schema change.
- **Separate boolean flags for modals**: would keep six loose states with
  hand-offs of two writes that can desync; the enforced union allows one modal
  at a time.
- **Keep the global tap lock to serialize mutations**: worked by accident (it
  was the only thing preventing concurrent transactions), but sacrificed rapid
  taps; correct serialization lives in the data layer, once for all database
  users (quantity, scan, price refresh).
