# Lists are independent and may overlap

The same Printing + Finish can appear in more than one List, with no blocking or
warning. The app does not keep an exclusive global inventory; each List is a
named slice of cards owned. This allows cases like “current deck” and “cards to
sell” at the same time, but means summing the value of several lists may count
the same card more than once.

## Alternatives considered

- Exclusivity per list, requiring moving/removing when adding to another.
- Duplicate warning across lists, without blocking.
- A global inventory with individual copies and lists as views.
