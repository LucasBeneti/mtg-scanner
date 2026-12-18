# Manual batch price refresh

Quote updates happen only when the user taps “Refresh prices”. The app uses
`POST /cards/collection` in batches of up to 75 cards, respecting ~550 ms
between requests, and applies partial success: it updates what came back, keeps
the previous price on failures, and shows a summary. The refresh updates the
current price and, opportunistically, the snapshot image URIs (ADR 0006); the
entry price of the last addition remains frozen.

## Alternatives considered

- Automatic refresh when opening the list, which would spend network/rate limit
  without intent.
- One call per card, simpler but expensive and subject to rate limits.
- “All or nothing” refresh, which would discard successful batches because of a
  single failure.
- Price history per refresh, out of MVP scope.
