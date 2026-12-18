# List items aggregate copies and store the last entry price

Each List item is one row per Printing + Finish with a quantity, instead of one
row per physical copy. The entry price is the market quote of the Finish at the
moment of the last addition and stays frozen; the current price is updated
separately by manual refresh. The choice keeps the UI and CRUD simple, at the
cost of not modeling condition, language, price paid, or per-copy history.

## Alternatives considered

- One row per physical copy, allowing condition/language/price paid per unit.
- Weighted average of additions, more faithful to the batch but less predictable
  for the user.
- Storing only the current price, losing the comparison with the entry moment.
