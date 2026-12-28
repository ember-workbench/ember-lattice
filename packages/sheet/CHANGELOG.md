# @ember-lattice/sheet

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

- 0fd2070: - A General number with ten digits or more keeps the zeros at its end. Before, 1234567890 showed as 123456789.
  - The cell editor, a fill and `replace` keep all the digits of a number. Before, an edit with no change cut 123456789012 to 123457000000, and in a locale with a decimal comma it made 1.5 a text.
  - A number in a cell with the format `@` shows, and `[m]` gives the right minute.
  - `LatticeSheet` shows the new workbook when `@workbook` changes.
  - When another user removes the open sheet, the first sheet shows. Before, the render threw.
  - An undo or a redo after a switch to another sheet goes to the sheet of the edit.
  - Remote ops on a row that goes in the same message do not throw.
  - A list validation takes the options `TRUE`, `FALSE` and `1.0`.
  - `replace` does nothing for an empty query, puts a replacement such as `$$` in as it is, and does not write a cell with no match.
  - The formula of a conditional format or a validation follows a delete of rows or columns, and a formula rule runs again when a cell that it reads changes. A color scale works on a range of more than 125,000 cells.
  - A new style does not take the ID of a style of the doc.
- 85d1422: - `LatticeSheet`: the text of an open editor stays in its own sheet. A press outside the grid (a tab, "Add sheet", the formula bar, a control of the page) and a focus that goes there save the editor. Before, the editor stayed open over the other sheet.
  - With `@collab`, a remote change reads the sheet of the open editor. Before, after a switch of the tab, the editor could take the value of the other sheet, and Enter wrote it into the first sheet.
  - A user removes a sheet while another user has an editor open there: this gives no error in the session.
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [a4d65fa]
- Updated dependencies [06bc715]
- Updated dependencies [7b7c2ab]
  - @ember-lattice/core@1.7.0
  - @ember-lattice/ember@1.7.0
  - @ember-lattice/formula@1.7.0

## 1.6.0

### Patch Changes

- Updated dependencies [4ac7beb]
  - @ember-lattice/ember@1.6.0
  - @ember-lattice/core@1.6.0
  - @ember-lattice/formula@1.6.0

## 1.5.0

### Patch Changes

- @ember-lattice/core@1.5.0
  - @ember-lattice/ember@1.5.0
  - @ember-lattice/formula@1.5.0

## 1.4.1

### Patch Changes

- @ember-lattice/core@1.4.1
  - @ember-lattice/ember@1.4.1
  - @ember-lattice/formula@1.4.1

## 1.4.0

### Minor Changes

- 9e2eb2b: Add live, collaborative column resize to the sheet (ADR 0035).

  - `@ember-lattice/sheet`: the `resizeCols` and `resizeRows` ops, `Sheet.colSizes` and `Sheet.rowSizes`, the optional `colSizes` and `rowSizes` of the sheet data of a `WorkbookDoc`, and `SIZE_LIMITS`, `fitSize` and `applySizes`. `LatticeSheet` has a separator on each column header. A drag sends a `resizeCols` op about 10 times each second and one final op. `SheetCollab.apply` gets an optional second argument `{ group }`.
  - `@ember-lattice/collab`: the wire ops, and `CollabSession.apply(ops, { group })`: applies in a row with the same group are one undo step.
  - `@ember-lattice/server`: the collab server accepts, clamps and stores the two ops.
  - `@ember-lattice/ember`: `LatticeGrid` gets `@onColumnResize(columnId, size, phase)`.
  - `@ember-lattice/test-support`: `HeaderCellHarness.resizeTo`, `SheetHarness.resizeColumn` and `SheetHarness.columnWidth`.

- d12b5da: Add live, collaborative row resize to the sheet (ADR 0035).

  - `@ember-lattice/ember`: `LatticeGrid` gets `@rowSizes` (fixed heights by row ID) and `@onRowResize(rowId, size, phase)`. The row number cell gets a horizontal separator: a drag, the arrow keys, and a double click (the default height). Pinned rows, row spans and the scroll range use the row heights.
  - `@ember-lattice/sheet`: `LatticeSheet` sends `resizeRows` ops during a row drag, as for columns. The engine watch uses the row heights.
  - `@ember-lattice/core`: the locale text `grid.resizeRow`.
  - `@ember-lattice/theme`: the style of the row separator.
  - `@ember-lattice/test-support`: `SheetHarness.resizeRow`, `rowHeight` and `cellHeight`.

### Patch Changes

- Updated dependencies [9e2eb2b]
- Updated dependencies [d12b5da]
  - @ember-lattice/ember@1.4.0
  - @ember-lattice/core@1.4.0
  - @ember-lattice/formula@1.4.0

## 1.3.0

### Patch Changes

- @ember-lattice/core@1.3.0
  - @ember-lattice/ember@1.3.0
  - @ember-lattice/formula@1.3.0

## 1.2.0

### Patch Changes

- 5794e50: The homepage and the docs links are now on https://ember-workbench.dev/.
- Updated dependencies [b4f44dd]
- Updated dependencies [5794e50]
- Updated dependencies [ab999fe]
- Updated dependencies [ab999fe]
- Updated dependencies [50820d3]
  - @ember-lattice/ember@1.2.0
  - @ember-lattice/core@1.2.0
  - @ember-lattice/formula@1.2.0

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [ae3ec30]
  - @ember-lattice/core@1.1.1
  - @ember-lattice/ember@1.1.1
  - @ember-lattice/formula@1.1.1

## 1.1.0

### Patch Changes

- Updated dependencies [f931851]
- Updated dependencies [f931851]
- Updated dependencies [f931851]
  - @ember-lattice/ember@1.1.0
  - @ember-lattice/core@1.1.0
  - @ember-lattice/formula@1.1.0

## 1.0.0

### Major Changes

- 7ce4af2: Lattice 1.0: one grid for every collection in Ember. Lists, feeds, tables, boards and
  spreadsheets come from one headless engine, a port of TanStack Table. It has 80 of the 81
  AG Grid features in the parity matrix; the external filter runs after grouping. The release has the client row models, the Lattice wire protocol with servers for Node,
  Rails and Python, an IronCalc spreadsheet with live collaboration, themes, test harnesses, Jig
  stories and Marquetry catalog entries.

### Patch Changes

- Updated dependencies [7ce4af2]
  - @ember-lattice/core@1.0.0
  - @ember-lattice/ember@1.0.0
  - @ember-lattice/formula@1.0.0
