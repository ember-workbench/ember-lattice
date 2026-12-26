---
'@ember-lattice/data': patch
---

- The server row models send the filters of `@ember-lattice/ui` to the server: a set filter with "(Blanks)", "does not contain", a multi filter, the quick filter and the advanced filter. Before, `toRowsRequest` dropped each filter value that was not one leaf, and the server gave all the rows.
- The infinite and the server row model ask for the row count again after rows come or go, also when the first block is out of view. Before, rows that a push added at the end could stay out of reach.
- The server row model drops an expanded group that the server does not have after a reload. When the group comes back, its rows load again.
- `applyTransaction` takes more than 100,000 new rows.
