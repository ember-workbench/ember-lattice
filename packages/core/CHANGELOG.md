# @ember-lattice/core

## 1.7.0

### Minor Changes

- 7b7c2ab: `LatticeSheet`: build a formula with the mouse. This works in a cell and in the formula bar. While the formula is open, a click on a cell adds its reference, and a drag adds a range. Before, a click saved the formula that was not complete, or lost the text of the bar. Each reference has a color in the text and on its cells. The formula bar has a cancel button, an accept button and a function menu, and the cell editor has the function list. The save adds the closing brackets that are missing.

  - `LatticeGrid` has a pointing hook, `@pointing` (`GridPointing`). A press goes to the hook before the grid saves an edit.
  - The text of the formula bar saves in its own cell when the focus leaves the bar. A bar with no typed text takes the change of another user.
  - The function list opens only after the user types.
  - With no `@editing`, the formula bar is read-only, as the README says. Before, the user could type in it and Enter saved the text.
  - The signature of a function does not move the grid.
  - The cell editor of a sheet has the role `combobox`, for its function list. Before, it was a `textbox`.
  - `SheetHarness` has `point`, `pointRange`, `insertFunction`, `refAt`, `refsInField`, and the buttons of the bar.
  - With `@collab`, the sheet sends the lock of a cell after the render. Before, an app that shows the presence stopped in development when a user opened a cell editor.

### Patch Changes

- b75fea5: - `moveCellSelection` and `extendCellSelection` cross the merged cell of the row on a page after the first. Before, they looked for a merge at the same place of the first page.
  - A `spanColumns` with a fraction covers the columns that it spans, and no more.
- b75fea5: The filters `between` and `betweenInclusive` read a `null` endpoint as no limit. Flex columns fill the free width when one column is below its minimum and another is above its maximum. A calculated column compares two dates by time, and evaluates a long sum. After a function of the app throws, the next read calls it again.
- b75fea5: A pinned row that a filter removes from its group does not stop the table. "Select all" operates directly after a change of the grouping. The aggregation `last` gives the last row when the rows have two or more groupings. A sort by a column with two or more aggregations does not stop a grouped table.

## 1.6.0

No changes in this release.

## 1.5.0

No changes in this release.

## 1.4.1

No changes in this release.

## 1.4.0

### Minor Changes

- d12b5da: Add live, collaborative row resize to the sheet (ADR 0035).

  - `@ember-lattice/ember`: `LatticeGrid` gets `@rowSizes` (fixed heights by row ID) and `@onRowResize(rowId, size, phase)`. The row number cell gets a horizontal separator: a drag, the arrow keys, and a double click (the default height). Pinned rows, row spans and the scroll range use the row heights.
  - `@ember-lattice/sheet`: `LatticeSheet` sends `resizeRows` ops during a row drag, as for columns. The engine watch uses the row heights.
  - `@ember-lattice/core`: the locale text `grid.resizeRow`.
  - `@ember-lattice/theme`: the style of the row separator.
  - `@ember-lattice/test-support`: `SheetHarness.resizeRow`, `rowHeight` and `cellHeight`.

## 1.3.0

No changes in this release.

## 1.2.0

### Minor Changes

- b4f44dd: `LatticeBoard` gets swimlanes, a second dimension of lanes (ADR 0034).

  - `@swimlanes`, `@swimlaneOf` and `@swimlaneLabel` put the cards in one row for each swimlane,
    with one cell for each lane. A row is a group with a heading. A cell is a lane listbox.
  - `@onMove` gets two more arguments: `toSwimlane` and `fromSwimlane`.
  - A drag can drop a card in any cell. With the keyboard, ArrowDown at the end of a cell goes to
    the next swimlane, and ArrowUp at the start goes to the previous swimlane.
  - The locale text gets `board.cell`: the name of a cell listbox and the place in the messages.
  - The theme styles the swimlane rows. A board with no `@swimlanes` has the same DOM as before.

- 50820d3: `LatticeTimeline`, a new surface (ADR 0031): one row for each item, with a bar on a number axis.

  - The rows of one group are together, under a group row.
  - `after` draws a link from the end of each blocker to the start of the item.
  - `range` draws a range line under the bar, and `@band` draws a span in a foot row, with marks.
  - The rows are virtual, and the ticks of the axis are on the horizontal virtualizer.
  - One tab stop. The arrow keys, PageUp, PageDown, Home and End move between the bars. Enter,
    Space and a click call `@onSelect`.
  - The locale text gets `timeline.items`, `timeline.axis`, `timeline.bar` and `timeline.span`.
  - The theme styles the timeline. The app styles the tones of the bars with `data-tone`.

### Patch Changes

- 5794e50: The homepage and the docs links are now on https://ember-workbench.dev/.

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.

## 1.1.0

No changes in this release.

## 1.0.0

### Major Changes

- 7ce4af2: Lattice 1.0: one grid for every collection in Ember. Lists, feeds, tables, boards and
  spreadsheets come from one headless engine, a port of TanStack Table. It has 80 of the 81
  AG Grid features in the parity matrix; the external filter runs after grouping. The release has the client row models, the Lattice wire protocol with servers for Node,
  Rails and Python, an IronCalc spreadsheet with live collaboration, themes, test harnesses, Jig
  stories and Marquetry catalog entries.
