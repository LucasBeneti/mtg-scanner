# List item detail modal

The list row is dense: thumbnail, quantity, and removal. To see the card with
clarity, tapping the image/name opens a centered modal (`AnimatedModal`) with a
full-width image, the Printing identity, quantity, and all price data — market,
entry, override, note, last added, and last updated.

The modal is read-only and uses the local snapshot: it does not fetch oracle
text or query Scryfall. The “Edit price” button closes the detail and opens the
existing `PriceOverrideModal`; when the editor closes, the user returns to the
list. This avoids stacking two native `Modal`s, a pattern the app does not use
yet.

The large image comes from `imageUriLarge`, a new optional snapshot field. Old
lists keep `imageUriNormal` until the next “Refresh prices”, which already
receives full cards from Scryfall and now writes only the URIs into the
snapshot JSON, preserving name, type, rarity, and finishes (ADR 0004). The row
keeps using the smaller normal image.

## Consequences

- The detail becomes the place to read price data previously exclusive to the
  edit modal (ADR 0005).
- The effective price leaves the row; editing stays in the detail modal.
- The image+name block gets a chevron and a single accessibility label.
- The modal inherits the list's active currency; it does not duplicate the
  `CurrencyToggle`.
- The higher resolution only appears on new items or after a price refresh.

## Alternatives considered

- **Draggable bottom sheet like `CardResultSheet`**: would duplicate the
  scanner's gesture and state; the centered modal reuses the shell of modals
  already used in the list.
- **Stacking the price editor over the detail**: better continuity, but two
  simultaneous native `Modal`s with no precedent in the app and risk on iOS.
- **Fetching oracle text or the full card when opening**: introduces network,
  loading, and offline failure into a local-first flow.
- **Rebuilding the whole snapshot on refresh**: would unfreeze name, type, and
  rarity unnecessarily; backfill remains restricted to images.
