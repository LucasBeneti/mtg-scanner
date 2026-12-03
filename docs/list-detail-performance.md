# ListDetailScreen — Performance Findings

Audit of `src/screens/ListDetailScreen.tsx` and its data flow (`useListDetail`,
`ListItemRow`, `useMoney`/`useFxRate`, `listsRepository`, `priceRefresh`).
Ordered roughly by impact. **Status (dez/2026): implemented** — findings #1–#9
are resolved and #10 is partially applied; the per-finding "Resolvido" notes
below point to what landed, and the behavior decisions are recorded in
`docs/adr/0007-atualizacao-otimista-de-quantidade.md`. The text below
describes the *pre-refactor* behavior and is kept as the audit record.

## TL;DR — the render storm before the fix

One "+" tap currently causes:

1. `pendingItemId` set → **all rows re-render** (new callback identities).
2. DB write (`touchListAccess`) + full read (`getListDetail`) → `detail`
   replaced → **all rows re-render** (new item object identities *and* new
   callbacks).
3. `pendingItemId` cleared → **all rows re-render again**.

Plus the ~190-line inline `ListHeaderComponent` is fully reconciled on each
pass. The three fixes that remove ~90% of this: **#1 optimistic patch**,
**#2 stable callbacks**, **#3 extracted memoized header** (which subsumes #5).

---

## 1. Full DB reload on every +/- tap (biggest one)

**Problem:** `handleIncrement`/`handleDecrement` (ListDetailScreen.tsx:148–206)
call `await reload()` after each mutation. `reload()` → `getListDetail()`
re-SELECTs the list row **and every item row**, re-maps them
(`mapListItemRow`), and recomputes totals (listsRepository.ts:305–335).

**How it hurts:**
- Every tap on one row costs a full table read for the whole list.
- `setDetail(result)` produces a brand-new `items` array with brand-new object
  identities for every item. Keys stay stable (no remount), but
  `React.memo(ListItemRow)` can never bail out — every visible row re-renders
  on every tap, even rows that didn't change.
- Perceived latency: the row stays dimmed/`isPending` for the entire DB
  round-trip instead of updating instantly.

**Fix:** Optimistic/local patch. Have the repository mutation return the
updated row (or apply `quantity ± 1` locally), then:

```ts
setDetail(prev => prev && {
  ...prev,
  items: prev.items.map(it => it.id === itemId ? { ...it, quantity: next } : it),
  ...calculateListTotals(nextItems), // pure function of items
});
```

Only the touched item gets a new reference → only that row re-renders. Keep
`reload()` for focus/price-refresh events where anything could have changed.

> **Resolvido:** patch otimista via `patchItemQuantity` em `useListDetail`;
> `calculateListTotals` movida para `utils/listPrice.ts` (com testes); o
> patch troca só o item tocado e recalcula os totais localmente.

## 2. Unstable callback identities defeat `React.memo` anyway

**Problem:** Even with #1 fixed, memoization is sabotaged by the callbacks:

- `handleIncrement`/`handleDecrement` depend on
  `[detail, pendingItemId, reload, t]`. `pendingItemId` changes **twice per
  tap**; `detail` changes on every reload.
- `handleRemoveRequest`/`handleOpenDetail` depend on `[detail]`.

**How it happens:** Each identity change flows into `renderItem` as new
`onIncrement`/`onDecrement`/`onRemove`/`onOpenDetail` props → `React.memo`
sees new function references → **every visible row re-renders**. One tap ≈ 3
full list render passes.

**Fix:** Make handlers stable for the screen's lifetime:
- Gate the pending state with a ref (`pendingRef.current`) instead of closing
  over `pendingItemId` — the state stays only for the `isPending` row prop.
- Read `detail` from a ref for analytics lookups — or better, change the
  callback signature so the row passes what's needed (`onIncrement(item)`),
  removing the `detail` dependency entirely.

Goal: one callback identity forever; then only rows whose `item` reference or
`isPending` boolean actually changed will re-render.

> **Resolvido:** as linhas repassam o `CardListItem` inteiro
> (`onIncrement(item)` etc.); sem `pendingItemId`, todas as callbacks ficam
> estáveis e o memo funciona.

## 3. The ~190-line inline `ListHeaderComponent`

**Problem:** ListDetailScreen.tsx:394–583 builds the entire header (back
button, title, summary card, currency toggle, rate row, refresh row, add-cards
button, rename/delete buttons, section header, error text) as inline JSX.

**How it happens:** Any state change anywhere in the screen — a progress tick,
`pendingItemId` toggling, opening a modal — recreates the whole header element
tree and re-renders every `Pressable`, `Text`, and `CurrencyToggle` inside it.
Largest single chunk of wasted reconciliation per render.

**Fix:** Extract a `<ListHeader>` wrapped in `React.memo`, passing
primitives/stable callbacks (`name`, `cardCount`, `estimatedValue`,
`isRefreshing`, `onRefresh`, …). Even better: move header-only state
(`refreshResult`, `refreshError`, `refreshProgress`) *inside* it, so progress
ticks never touch the screen component (also solves #5).

> **Resolvido:** `src/components/list/ListHeader.tsx` memoizado, dono do
> fluxo completo de refresh via `usePriceRefresh` interno (inclui #5).

## 4. State bloat at the screen root — everything re-renders everything

**Problem:** 12 `useState` calls live in one component rendering header + list
+ 5 modals. Modal flags (`isRenameOpen`, `isDeleteOpen`, `itemToRemove`,
`itemToEditPrice`, `itemToClearOverride`, `detailItemId`), `actionError`,
refresh state, and list state are all colocated.

**How it happens:** Opening the rename dialog re-renders the FlatList, all
rows, and the header. Every state change is a screen-wide render because
nothing is isolated.

**Fix:** Colocate state with the subtree that uses it:
- A `<ListModals>` host owning all modal open/close state (rows only emit
  item ids; the host looks up the item).
- Header state inside `ListHeader` (#3).
- Screen level keeps: `detail`, `pendingItemId`, maybe `actionError`.
- Consider `useReducer` for the modal state machine — several modals hand off
  to each other (`detailItem → itemToEditPrice → itemToClearOverride`), which
  is really one state.

> **Resolvido:** um único `useState<ListModal>` com union discriminado na
> tela + host presentacional `src/components/list/ListModals.tsx` (sem
> reducer — as trocas de modal viraram uma única chamada `setModal`).

## 5. Price-refresh progress ticks re-render the whole screen

**Problem:** `onProgress: (processed, total) => setRefreshProgress({...})`
(ListDetailScreen.tsx:252) fires once per Scryfall batch (scryfall.ts:342) and
sets state at the screen root.

**How it happens:** Every tick re-renders the entire screen: header recreated
(#3), `renderItem` closure re-invoked for every cell in the window — repeated
full-tree renders during network + DB work.

**Fix:** Fold into #3/#4 — a small `RefreshProgressText` (or the header
itself) subscribes to progress so ticks stay local. If kept at screen level,
at least throttle (only set when the percentage actually changes).

> **Resolvido:** o progresso vive dentro de `ListHeader` (hook
> `usePriceRefresh`); cada tick re-renderiza só o header.

## 6. A DB **write** on every reload

**Problem:** `loadDetail` (useListDetail.ts:20–27) always runs
`touchListAccess(listId)` — `UPDATE lists SET last_accessed_at = ...` — and
`reload()` calls `loadDetail`.

**How it happens:** Every "+" tap = 1 write + full read (#1).
`last_accessed_at` semantically means "user opened this list", not "user
tapped a stepper"; also serializes a write before each read.

**Fix:** Split them — touch once in the `useFocusEffect`; make `reload()`
read-only.

> **Resolvido:** o `useFocusEffect` toca uma vez e o `reload` é somente
> leitura. *Correção de fato do audit:* as mutations de quantidade
> **também** escreviam `last_accessed_at` dentro das próprias transações
> (não só o `touchListAccess` do reload) — esse write por toque foi removido
> junto (ADR 0007, recência = abertura da lista).

## 7. Focus effect always replaces `detail`, even when nothing changed

**Problem:** Returning from the scanner (or any navigation), the
`useFocusEffect` re-fetches and unconditionally calls `setDetail(result)`
(useListDetail.ts:52).

**How it happens:** New identities for the list and all items → every row
re-renders on every refocus, even when the data is identical (open scanner,
scan nothing, come back).

**Fix:** Compare before setting — cheap fingerprint (`items.length`,
max `last_added_at`, sum of quantities, or the list's `updated_at` column);
only `setDetail` when it differs.

> **Resolvido:** `listDetailsEqual` (em `utils/listPrice.ts`, com testes)
> compara campo a campo; `setDetail` só acontece quando algo mudou. Sem
> migração — `lastAccessedAt` fica fora da comparação porque muda a cada
> abertura e não afeta a exibição.

## 8. Inline `ItemSeparatorComponent` — separators remount every render

**Problem:** `ItemSeparatorComponent={() => <View style={styles.itemSeparator} />}`
(ListDetailScreen.tsx:393).

**How it happens:** A new component *type* (function identity) every render.
React unmounts/remounts every separator on every screen render — constant view
churn for zero visual change, amplified by the render storm (#2, #5).

**Fix:** Hoist to module scope (`const ItemSeparator = () => <View ... />`).
Same for `contentContainerStyle`: the inline array + object literal is
recreated each render — memoize on `insets`.

> **Resolvido:** `ItemSeparator` e o estilo dele vivem em nível de módulo;
> `contentContainerStyle` é memoizado em `insets.top/bottom`.

## 9. FX context: status flags re-render every row

**Problem:** Every `ListItemRow` consumes `useMoney()` → `useFxRate()` (the
whole context object), whose value includes volatile flags: `isLoading`,
`isRefreshing`, `isStale`, `error` (useFxRate.tsx:205–227).

**How it happens:** Pressing the small "refresh rate" button flips
`isRefreshing` true → false. Context consumers re-render on *any* context
value change regardless of which fields they use — all visible rows re-render
twice because a spinner toggled, even in USD mode where the rate isn't used.
Background revalidation on app-foreground does the same.

**Fix:** Split the context: a "data" context (`rate`, `currency`,
`setCurrency`) and a "status" context (`isLoading`, `isRefreshing`, `error`,
`isStale`). Rows/`useMoney` consume only data; the header consumes both.
(Alternative: `use-context-selector`, but splitting is dependency-free.)

Minor, same area: `imageSource = getCardImageSourceFromUri(...)`
(ListItemRow.tsx:44) builds a new source object per row render — wrap in
`useMemo` keyed on `item.snapshot.imageUriNormal`.

> **Resolvido:** contexto dividido em dados (`useFxData`, consumido por
> `useMoney`) e status (`useFxStatus`); `useFxRate()` mantém a visão
> composta para header e modais. `imageSource` da row agora é memoizado.

## 10. FlatList tuning for long lists

**Problem:** No `initialNumToRender`, `maxToRenderPerBatch`, `windowSize`, or
`removeClippedSubviews`. Rows are heavy: a network `Image`, ~10 `Text` nodes,
3 `PressableScale`s (each with 2 shared values + animated style), plus
entering/exiting animation wrappers.

**How it happens:** Defaults keep a fairly large window mounted; on a
200-card list, scrolling keeps ~21 screens' worth of heavy rows alive, and
initial mount renders more than needed.

**Fix:** Add modest tuning (`initialNumToRender={8}`, `windowSize={7}`,
`maxToRenderPerBatch={8}`, `removeClippedSubviews` on Android) and measure.
`getItemLayout` isn't viable (variable-height names/badges). If lists
routinely reach hundreds of items, `@shopify/flash-list` is the bigger
structural win — but fix #1–#3 first; they dominate.

> **Parcialmente resolvido:** `initialNumToRender={8}` e
> `maxToRenderPerBatch={8}` aplicados. `windowSize` e
> `removeClippedSubviews` ficam para depois de medir em dispositivo real
> (`windowSize` pequeno causa áreas em branco no scroll rápido e
> `removeClippedSubviews` tem glitches conhecidos com as animações de
> entrada/saída dos rows). FlashList fora do escopo.

---

## Suggested first batch

**Concluído.** #1, #2, #3, #8 (e #5, que vivia no header) foram aplicados
juntos, seguidos de #6/#7, #9 e os props seguros de #10 — tudo em uma única
série de commits na mesma árvore de trabalho. Pendente: medir em dispositivo
e avaliar `windowSize`/`removeClippedSubviews` (e FlashList, se listas
grandes forem comuns).
