# @ember-lattice/test-support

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

## 1.6.0

### Minor Changes

- 4ac7beb: Add `@dropPlace='gap'` and the state hooks of a drag to `LatticeBoard` (ADR 0036).

  - `@ember-lattice/ember`: `LatticeBoard` gets `@dropPlace` (`'line'` or `'gap'`, default `'line'`). With `'gap'`, during a pointer drag the source card leaves the flow of its lane. The cards move with an inline `transform` to open a gap of the height of the dragged card. `.lt-board-drop-slot` is at the gap. The default does not change: the board shows the drop line.
  - `@ember-lattice/ember`: state hooks for the motion of an app, with the line and with the gap. `data-drag-phase` on the board, `data-lifted`, `data-dropping` and `--lt-board-drag-tilt` on the preview, `data-drop-target` on the lane of the drop place, and `data-landed` on the dropped card for 600 ms. On pointerup the board sets `data-dropping` on the preview. The board waits only when `data-dropping` adds a transition on `transform`: the preview has no such transition before the attribute, and it has one after. Then the board moves the preview to the drop place and calls `@onMove` after the `transitionend` of the preview. In all other conditions it calls `@onMove` at once, in the task of the pointerup, as before. This is so with no transition on the preview, with `prefers-reduced-motion`, and with a transition that the preview has in all its states (for example `.lt-board-drag-preview { transition: all 150ms }`). So the default does not change for an app that has such a rule. When a card lands again while it has `data-landed`, the board removes the attribute and adds it again in the next frame. Lattice sets no transition.
  - `@ember-lattice/ember`: with `'gap'`, the slot and the put-down point stay in the view of the lane scroller, as the drop line does.
  - `@ember-lattice/theme`: the structural styles of the slot and of the gap mode, and a default look of the slot. No motion. Only the list of the lane itself gets the room of the gap (`--lt-board-gap`). The theme resets `--lt-board-gap` on `.lt-board-card`, so a list or a board in a card does not change.
  - `@ember-lattice/test-support`: `BoardHarness.moveDrag`, `dropPlace`, `dragPhase`, `previewState`, `dragTilt`, `dropTarget`, `dropSlot`, `dragSource`, `landedCard` and `cardShift`.

## 1.5.0

No changes in this release.

## 1.4.1

### Patch Changes

- a6aa5b6: Grid: a range drag selects no page text.

  - `@ember-lattice/theme`: a body cell with `aria-selected` (a grid with cell ranges) and each
    header cell have `user-select: none`. Thus a cell drag, a Shift+click, a row number drag, a
    header drag and a fill handle drag select no page text. An input in these cells and the cell
    editor keep their text selection. In a grid with no cell ranges, the body cells do not change.
  - `@ember-lattice/test-support`: `GridEditHarness` has `dragRange`, `pageSelectionText` and
    `editorControlStyle`.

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

## 1.3.0

### Minor Changes

- 25fc10d: `HeaderCellHarness.press(key)` presses a key on a column header. Enter on a header toggles the
  sort.
- 25fc10d: New reads for the tests that move onto the harnesses. `GridHarness.renderedRowIds()` gives the
  `data-row-id` of each rendered body row, and `GridHarness.columnTexts(column)` gives the text of
  each rendered cell in a column, both in the order of `aria-rowindex`. `ListHarness.loadingText()`
  gives the text of the loading row of a list, or null.

  `BoardHarness.press(...keys)` presses keys on the element with the focus.
  `BoardHarness.focusedCard()`, `pickedUpCard()`, `cardIndex(id)`, `liveRegion()` and
  `isDragging()` read the state of a keyboard or pointer move.

  `ListHarness.press(id, key, modifiers)`, `scrollTo(top)`, `tabStops()`, `focusedItemId()`,
  `heldItemIds()`, `isMultiselectable()` and `loadingEdge()` drive and read the keyboard,
  the focus and the load state of a list.

  `GridHarness.rowCheckbox(rowIndex)` reads the select checkbox of a row,
  `GridHarness.focusedCell()` gives the cell with the focus, and `CellHarness.isPinned()` reads
  the pinned side of a cell.

  `GridHarness.density()`, `regions()`, `live()`, `focusedPart()`, `pressFocused(key)`,
  `selectedCellCount()` and `selectedRowIds()` read and drive the grid root: its density, its
  toolbar, side bar and status bar regions, its live region and the part with the focus.
  `HeaderCellHarness.isFocused()`, `labelText()` and `slotText()` read a header and its blocks.
  `CellHarness.isFocused()`, `role()` and `dispatch(type, init)` read a cell and send one DOM
  event to it, for example `contextmenu`.

  `GridHarness.viewBounds()` and `scrollInline(left)` read and scroll the view of the grid.
  `CellHarness.valueNow()` reads a progress bar in a cell, and `clickContent()` clicks the
  content of a cell renderer. `GridEditHarness.editorText()`, `focusedEditorControl()` and
  `isEditorListOpen()` read the open editor. `focusedName()` gives the name of the element with
  the focus in the page. `BoardHarness.markup()`, `isFirstInParent()`, `laneHeading(key)`,
  `startDrag(id)`, `endDrag()` and `dragPreview()` read the board and a pointer drag.

  `GridHarness.columnLabels()`, `isFirstInParent()`, `isMultiselectable()` and `rootMarkup()` read
  a template-form grid. `HeaderCellHarness.name()`, `ariaSort()`, `colSpan()` and
  `hasResizeHandle()` read a header, and `GridHarness.header()` also finds a header by its
  `data-column-id`. `CellHarness.contentTags()` gives the tags of the elements in a cell.

  `GridEditHarness.clickInEditor(name)` also finds an input by the text of its `<label>`, for
  example a star of a rating.

  `GridEditHarness.editorOptions()` and `isEditorInGrid()` read the open editor. New
  `RichSelectHarness` drives the rich select combobox: its list, its options, the active option,
  keys, typed text and a click on an option.

  `CellHarness.isExpandable()`, `groupLabel()`, `toggleLabel()` and `isToggleExpanded()` read a
  group row, a tree row and a detail toggle. `CellHarness.hasNote()`, `isInvalid()`,
  `describedBy()`, `descriptions()` and `style(property)` read a cell note, `aria-invalid`, the
  `aria-describedby` of a cell and a computed style.

  `GridHarness.totalRow()`, `groupHeaderLabels()`, `popup(kind)`, `scrollLeft()`, `rootLayout()`,
  `rowInfo(rowIndex)`, `renderedColumnIndexes(rowIndex)` and `overlayMessage()` read the total
  row, the group headers, an open tooltip or note, the inline scroll, the grid root, one body row,
  the rendered columns and the overlay message. `GridHarness.live()` also gives the name of the
  live region. `HeaderCellHarness.colIndex()` and `resizeLabel()` read a header.

  `GridHarness.ariaRowCount()`, `cellText(rowIndex, column)`, `busyRows()`, `failedRows()` and
  `rowColumnIds(rowIndex)` read a server model that loads and the cells of one row.
  `GridHarness.scrollTop()` and `scrollBlock(top)` read and set the vertical scroll.
  `CellHarness.rowSpan()`, `colSpan()`, `size()`, `bounds()` and `isLoading()` read a merged
  cell and a skeleton cell. `HeaderCellHarness.dragTo(column)` and `dragBy(dx)` drag a header with
  the pointer. `ChartHarness.isFirstInParent()` reads where the chart renders.

## 1.2.0

### Minor Changes

- b4f44dd: `BoardHarness` reads and drives a board with swimlanes. `swimlanes()` and `swimlaneTitle()` read
  the rows. `lane()`, `cardsIn()`, `laneTitle()` and `drag()` take an optional swimlane key.
- ab999fe: `ListHarness.firstVisibleItemId()` gives the ID of the first item in the view of the list. Use
  it to check where a scroll put the list.
- 50820d3: `TimelineHarness` drives a `LatticeTimeline`. It reads the bars, the groups, the links, the ticks
  and the band. It moves the focus with the keys, selects a bar, and scrolls a bar into the view.

### Patch Changes

- 5794e50: The homepage and the docs links are now on https://ember-workbench.dev/.
- ab999fe: `@ember-lattice/test-support` accepts Harnessed 0.11. The range of `@harnessed-ts/core` and
  `@harnessed-ts/dom` is `^0.10.0 || ^0.11.0`, so the harnesses can share the copy of Harnessed
  of an app on 0.10 or on 0.11. The test app and the guide now run on 0.11, and the whole gate
  passes with it. 0.11 adds only new exports to the API that the harnesses use.

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.

## 1.1.0

### Minor Changes

- f931851: `LatticeChart` has a template form (ADR 0028, FR-11). The block declares the chart:
  `<c.Category @column>` gives the column of the x-axis labels, and each
  `<c.Series @column @label @color>` gives one series, in template order. `@label` sets the series
  name, and `@color` sets its color. The declarations render no element. `@columns` and
  `@category` stay for the engine form. A chart with `@columns` and `<c.Series>`, or with
  `@category` and `<c.Category>`, fails.

  `ChartHarness.seriesColors()` reads the computed color of each series: the fill of a bar or an
  area, and the stroke of a line.

  `LatticeChart` takes `@data`: plain rows, in place of `@table`. Each declared column reads the
  key of its ID. `<c.Category>` takes `@label`.

## 1.0.0

### Major Changes

- 7ce4af2: Lattice 1.0: one grid for every collection in Ember. Lists, feeds, tables, boards and
  spreadsheets come from one headless engine, a port of TanStack Table. It has 80 of the 81
  AG Grid features in the parity matrix; the external filter runs after grouping. The release has the client row models, the Lattice wire protocol with servers for Node,
  Rails and Python, an IronCalc spreadsheet with live collaboration, themes, test harnesses, Jig
  stories and Marquetry catalog entries.
