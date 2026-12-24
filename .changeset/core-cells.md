---
'@ember-lattice/core': patch
---

- `moveCellSelection` and `extendCellSelection` cross the merged cell of the row on a page after the first. Before, they looked for a merge at the same place of the first page.
- A `spanColumns` with a fraction covers the columns that it spans, and no more.
