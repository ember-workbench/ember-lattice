# @ember-lattice/ember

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

- a4d65fa: - Grid: a cell range is on the correct rows with `@externalFilter`, with an open detail row and on a page after the first. Before, the grid marked, copied, cut and filled other rows. A paste skips a detail row; before, the grid refused it.
  - Grid: the context menu of a cell outside the ranges selects that cell. Before, "Copy" in the menu took the old range.
  - Grid: a user resize stays in `minSize` and `maxSize` of the column. `@onColumnResize` and the table state get the size that shows.
  - Grid: the pinned bottom rows stay at the end of the view when the height of the grid changes.
  - Grid: with `@rowModel`, a paste with a quote in the middle of a cell counts each line, so a paste that reaches a row that is not loaded is refused as a whole.
  - List: `@onLoadMore` or `@onLoadPrevious` that throws ends the loading state.
  - Board: a drop of a card that left `@items` during the drag is canceled, and `@onMove` gets the item of `@items` now, not the item of the start of the drag.
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [85d1422]
- Updated dependencies [5beb728]
- Updated dependencies [ae8a88a]
- Updated dependencies [7b7c2ab]
- Updated dependencies [4877cef]
  - @ember-lattice/core@1.7.0
  - @ember-lattice/data@1.7.0
  - @ember-lattice/virtual@1.7.0

## 1.6.0

### Minor Changes

- 4ac7beb: Add `@dropPlace='gap'` and the state hooks of a drag to `LatticeBoard` (ADR 0036).

  - `@ember-lattice/ember`: `LatticeBoard` gets `@dropPlace` (`'line'` or `'gap'`, default `'line'`). With `'gap'`, during a pointer drag the source card leaves the flow of its lane. The cards move with an inline `transform` to open a gap of the height of the dragged card. `.lt-board-drop-slot` is at the gap. The default does not change: the board shows the drop line.
  - `@ember-lattice/ember`: state hooks for the motion of an app, with the line and with the gap. `data-drag-phase` on the board, `data-lifted`, `data-dropping` and `--lt-board-drag-tilt` on the preview, `data-drop-target` on the lane of the drop place, and `data-landed` on the dropped card for 600 ms. On pointerup the board sets `data-dropping` on the preview. The board waits only when `data-dropping` adds a transition on `transform`: the preview has no such transition before the attribute, and it has one after. Then the board moves the preview to the drop place and calls `@onMove` after the `transitionend` of the preview. In all other conditions it calls `@onMove` at once, in the task of the pointerup, as before. This is so with no transition on the preview, with `prefers-reduced-motion`, and with a transition that the preview has in all its states (for example `.lt-board-drag-preview { transition: all 150ms }`). So the default does not change for an app that has such a rule. When a card lands again while it has `data-landed`, the board removes the attribute and adds it again in the next frame. Lattice sets no transition.
  - `@ember-lattice/ember`: with `'gap'`, the slot and the put-down point stay in the view of the lane scroller, as the drop line does.
  - `@ember-lattice/theme`: the structural styles of the slot and of the gap mode, and a default look of the slot. No motion. Only the list of the lane itself gets the room of the gap (`--lt-board-gap`). The theme resets `--lt-board-gap` on `.lt-board-card`, so a list or a board in a card does not change.
  - `@ember-lattice/test-support`: `BoardHarness.moveDrag`, `dropPlace`, `dragPhase`, `previewState`, `dragTilt`, `dropTarget`, `dropSlot`, `dragSource`, `landedCard` and `cardShift`.

### Patch Changes

- @ember-lattice/core@1.6.0
  - @ember-lattice/data@1.6.0
  - @ember-lattice/virtual@1.6.0

## 1.5.0

### Patch Changes

- @ember-lattice/core@1.5.0
  - @ember-lattice/data@1.5.0
  - @ember-lattice/virtual@1.5.0

## 1.4.1

### Patch Changes

- @ember-lattice/core@1.4.1
  - @ember-lattice/data@1.4.1
  - @ember-lattice/virtual@1.4.1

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

- Updated dependencies [d12b5da]
  - @ember-lattice/core@1.4.0
  - @ember-lattice/data@1.4.0
  - @ember-lattice/virtual@1.4.0

## 1.3.0

### Patch Changes

- @ember-lattice/core@1.3.0
  - @ember-lattice/data@1.3.0
  - @ember-lattice/virtual@1.3.0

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

- ab999fe: `LatticeList` gets the calls that a diff view needs (ADR 0030):

  - `@estimateSize` takes a function `(item, index) => px`, or a number as before.
  - The block gets the same item while the item, its index and its place do not change. So a
    scroll does not render the items again that stay in range.
  - `LatticeList.handle()` makes a `ListHandle`. Give it to `@handle`. Then
    `handle.scrollToItem(id, { align, behavior })` scrolls an item into the view.
  - `@onUserScroll` gets `{ scrolling, firstId, firstIndex }` when a scroll of the user starts and
    ends. `handle.isUserScrolling` is true during the scroll. A scroll of the user stops a handle
    scroll that has not landed.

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
- ab999fe: `LatticeGrid` runs the flex pass for a new `@table` when the grid width does not change. Before
  this fix, a `flex` column of the new table kept its `size` and did not fill the grid. A resize or
  an auto-size takes a flex column out of flex only in its own table.
- Updated dependencies [b4f44dd]
- Updated dependencies [5794e50]
- Updated dependencies [50820d3]
- Updated dependencies [ab999fe]
  - @ember-lattice/core@1.2.0
  - @ember-lattice/data@1.2.0
  - @ember-lattice/virtual@1.2.0

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [ae3ec30]
  - @ember-lattice/core@1.1.1
  - @ember-lattice/data@1.1.1
  - @ember-lattice/virtual@1.1.1

## 1.1.0

### Minor Changes

- f931851: `LatticeBoard` has a template form (ADR 0028, FR-10). With no `@lanes`, the block declares the
  lanes and the card: one `<b.Lane @key @label>` for each lane, in template order, and
  `<b.Card as |item|>` for the content of each card. An optional `<:header as |lane|>` block in a
  lane replaces the label and the count in the lane title. `@label` of a lane is the lane name:
  the title, the name of the lane listbox and the text of the announcements. A lane in an
  `{{#if}}` block takes its place in the template.

  The engine form does not change: with `@lanes` and `@laneLabel`, the block is the content of
  each card. `@getItemId` is now optional. The default is the `id` key of the item, as text.

  The package also exports `DeclarationRegistry`, the registry of the declarations of the
  template form, for the other Lattice packages.

- f931851: Configure a grid in its template (ADR 0028). `LatticeGrid` takes the rows as `@data` and makes the
  table from the declarations in its block: `g.Column`, `g.ColumnGroup`, `g.SelectionColumn` and
  `g.RowNumberColumn`. A column takes `<:cell>`, `<:header>`, `<:headerEnd>` and `<:editor>` blocks.
  The grid also takes `@features`, `@initialState`, `@state`, `@onStateChange` and `@tableOptions`.

  - `<:toolbar>`, `<:statusBar>` and `<:sideBar>` get the table and the grid root.
  - `@rowModel` takes a function that makes the model from the table of the grid:
    `ServerRowModel.forGrid({ source })`. The pivot columns of the server row model go after the
    declared columns.
  - `persistGridState` takes the `@stateHost` handle and waits for the table of the grid.
  - The chrome blocks and the `@stateHost` handle give the table as `GridEngineTable`, the engine
    table type. The components of `@ember-lattice/ui` and `persistGridState` take it.
  - `GridRowModel<T>` has the row type, and `forGrid` of each row model keeps the row type of its
    source. The grid gets its row type from `@rowModel`, as it does from `@data`.
  - The grid disconnects a row model that it made from a `@rowModel` function: when the grid goes,
    or when a new function replaces the model.
  - `g.SelectionColumn` and `g.RowNumberColumn` take `@pinned` and `@hidden`.
  - The editing args (`@editor`, `@editable`, `@schema`, `@parse`, `@options`) and the filter arg
    (`@filter`) are args of `g.Column`.

  `@table` and `constructTable` stay. Nothing is removed or deprecated.

### Patch Changes

- f931851: A scroll restyles fewer elements. The theme wrapped the text of a measured row
  (`@rowHeight="auto"`) by a rule on the `style` attribute of the row. The grid writes that attribute
  on each scroll, so the browser restyled each cell of each row on each scroll. The grid now sets
  `data-measured` on a measured row, and the theme selects the row by that attribute. A `<:cell>`
  block of the template form keeps the anchor element of its slot, so a scroll adds no anchor
  element. A full cell still renders its block again for a new row. Update `@ember-lattice/theme` and
  `@ember-lattice/ember` together: the new theme needs `data-measured` from the grid.
- Updated dependencies [f931851]
  - @ember-lattice/data@1.1.0
  - @ember-lattice/core@1.1.0
  - @ember-lattice/virtual@1.1.0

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
  - @ember-lattice/data@1.0.0
  - @ember-lattice/virtual@1.0.0
