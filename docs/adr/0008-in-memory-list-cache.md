# In-memory cache for list details and summaries

Reopening a list (or the Home / “All lists”) in the same session paints on the
first frame: hooks hydrate state synchronously from an in-memory cache before
any I/O, and the focus effect validates against SQLite right after, applying
only what changed. The pattern is stale-while-revalidate with the local
database as the source of truth — validation uses `listDetailsEqual`
(structural comparison that ignores `lastAccessedAt`) on the detail, and the
canonical merge on summaries.

The summary cache stores a single canonical array sorted by recency (matching
the SQL `ORDER BY`). Home asks for the 3 most recent, which are by definition
the top of the array; merging the “N recent” refetch puts those entries at the
front and deduplicates by id, preserving the order of the rest. “All lists”
rebuilds the entire array.

Writes always go through the same point: `applyDetail` and `applySummaries`
update state and cache together, so the cache never diverges from what is on
screen. Deleting a list explicitly invalidates both caches — it is the only
mutation path that does not reload (the screen leaves navigation).

The caches are volatile by design: they die with the process, and the app is
local-first — the “server” is milliseconds away, and any residual inconsistency
is fixed by the next focus refetch.

## Consequences

- Reopening a list, Home, or “All lists” no longer shows a loading state; the
  first opening in a session still has a legitimate loading state (nothing to
  hydrate).
- Data changed outside the screen (e.g., the scanner adds cards) appears in
  stale-while-revalidate fashion: stale rows for tens of milliseconds until the
  focus refetch.
- Detail is capped at 24 lists (prevents memory growing unbounded with large
  lists); summaries, 100 entries. Evicted entries reload from the database on
  the next opening.
- No new dependencies; the hooks interface did not change
  (`detail/summaries, isLoading, error, reload`), so screens and components
  were untouched — except post-deletion invalidation.
- If the app ever gets real server state (slow network, retries, invalidation
  across many screens), the same hooks contract allows swapping the
  implementation for TanStack Query without touching screens.

## Alternatives considered

- **TanStack Query (`@tanstack/react-query`)**: would bring cache, refetch on
  focus, and `useMutation` out of the box, but most of the machinery
  (retry/backoff, network states, network dedupe) is redundant for a
  millisecond local database; would require a new dependency and provider.
  Discarded for now — the hooks contract keeps the door open.
- **Passing the `ListSummary` through the route to paint the header on first
  open**: only improves the first access and couples screens via params; the
  cache covers the common case (reopening) without that coupling.
- **No cache (status quo)**: every return to the screen flashes a full-screen
  loading state even though the data is already on the device.
