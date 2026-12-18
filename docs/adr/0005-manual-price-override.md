# Manual price (Price override) per List item

Scryfall sometimes returns inconsistent values or does not cover specific
finishes of a Printing. To fix this without leaving the app, each List item
accepts a **Price override**: a unit price manually set by the user, with an
optional note (up to 120 characters) and the last-edited date.

The effective price of a List item becomes:

```
Price override ?? Current price ?? Entry price
```

The override is stored in `price_override_usd_cents`, always in USD, and wins
over Current price in the Estimated value. It **does not** overwrite
`current_price_usd_cents`: refresh keeps updating the market price underneath,
which lets the user compare the correction with the API and decide when to
remove it.

## Lifecycle

- **Preserved** on “Refresh prices”: refresh writes `current_price` and keeps
  the override.
- **Preserved** when re-scanning the same card (quantity sum) and when changing
  the quantity.
- **Only removed** by explicit removal (“Remove manual price”, with
  confirmation) or deletion of the item/list.
- The note and date go with the override; removing it erases both.

## Scope and presentation

- The override is **per List item** (Printing + Finish), not global. Lists
  remain independent (ADR 0003).
- It is **unit-level**: the line total and the Estimated value use
  `quantity × effective price`.
- In the row, the signal is minimal: a `Manual` badge and an `obs.` chip when
  there is a note. The effective price, market price, full note, and date live
  in the item's read-only detail (ADR 0006); when the entry differs from the
  market, the row still shows the comparison line. The “Edit price” modal is
  the only place to edit.
- The input follows the active currency (BRL converts to USD at the current
  rate); only the USD value is persisted, so the R$ value may vary by a few
  cents after saving.
- Valid values: `0` up to US$ 99,000,000.00, rounded to the cent. Negative,
  empty, and non-numeric values are rejected.
- Saving a price equal to market still creates the override: the intent to
  annotate/edit is recorded even without a change in value.

## Non-goals

- Editing the price through the scanner flow / `CardResultSheet`.
- Editing the Entry price or the Current price — both keep coming from the API.
- Per-copy price (ADR 0002).
- Override history: only the last edit is kept.
- Cross-device sync.

## Alternatives considered

- **Global override per Printing + Finish**, fixing it once across all lists:
  would violate list independence and require explaining why the same item
  appears with different prices.
- **Overwriting `current_price_usd_cents`**: simpler, but the user would lose
  the market reference and would not know whether the correction still makes
  sense.
