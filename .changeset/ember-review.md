---
'@ember-lattice/ember': patch
---

- Grid: a cell range is on the correct rows with `@externalFilter`, with an open detail row and on a page after the first. Before, the grid marked, copied, cut and filled other rows. A paste skips a detail row; before, the grid refused it.
- Grid: the context menu of a cell outside the ranges selects that cell. Before, "Copy" in the menu took the old range.
- Grid: a user resize stays in `minSize` and `maxSize` of the column. `@onColumnResize` and the table state get the size that shows.
- Grid: the pinned bottom rows stay at the end of the view when the height of the grid changes.
- Grid: with `@rowModel`, a paste with a quote in the middle of a cell counts each line, so a paste that reaches a row that is not loaded is refused as a whole.
- List: `@onLoadMore` or `@onLoadPrevious` that throws ends the loading state.
- Board: a drop of a card that left `@items` during the drag is canceled, and `@onMove` gets the item of `@items` now, not the item of the start of the drag.
