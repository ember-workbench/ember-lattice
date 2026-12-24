# @ember-lattice/test-support

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

Test harnesses for the Lattice grid, built on [harnessed](https://ember-workbench.dev/harnessed/).
A test uses the harness to drive the grid as a person does. The harness reads only the grid DOM
and the ARIA attributes, not Lattice internals.

## Use it in an Ember rendering test

Install the harnessed driver and the QUnit checks in the app:

```bash
pnpm add -D @ember-lattice/test-support @harnessed-ts/ember @harnessed-ts/qunit
```

Call `install(QUnit)` from `@harnessed-ts/qunit` one time, in `tests/test-helper.ts`. Then
find the grid by its accessible name (`@label`):

```ts
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'

test('it sorts by total', async function (assert) {
  await render(
    <template>
      <LatticeGrid @data={{orders}} @label="Orders" as |g|>
        <g.Column @id="total" @label="Total" @sortable={{true}} />
      </LatticeGrid>
    </template>,
  )
  const grid = GridHarness.named(ember(), 'Orders')

  await grid.header('Total').toggleSort()
  assert.strictEqual(await grid.header('Total').sort(), 'ascending')
  await assert.harness(grid.cell(0, 'total')).readsAs('10')
  await a11yAudit()
})
```

The package is compiled. Your app does not need a decorator plugin for it.

## API

`GridHarness`:

| Member                          | Result                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| `GridHarness.named(env, label)` | The grid with this `aria-label`.                                                             |
| `rowCount()`                    | The number of data rows: `aria-rowcount` minus the header rows.                              |
| `columnCount()`                 | `aria-colcount`.                                                                             |
| `renderedRowIndexes()`          | The `aria-rowindex` of each rendered body row, in ascending order.                           |
| `headers()`                     | All column headers, also group headers, in DOM order. Use `count`, `nth`, `map`.             |
| `header(name)`                  | The column header with this name: its label, without the controls of a header slot.          |
| `cell(rowIndex, column)`        | The body cell. `rowIndex` is the 0-based data row. `column` is a column ID or a header name. |
| `activeCell()`                  | `{ rowIndex, column }` of the cell with `tabindex=0`, or `null`.                             |
| `scrollToRow(rowIndex)`         | Scrolls the row to the top and waits until it renders.                                       |
| `press(key, modifiers?)`        | Presses a key on the active cell. `modifiers` is `{ ctrlKey, shiftKey, altKey, metaKey }`.   |

`HeaderCellHarness`: `text()`, `sort()`, `toggleSort()`, `width()`, `resizeBy(dx)`,
`resizeTo(width, steps?)`, `isPinned()`.

`CellHarness`: `text()`, `focus()`, `isActive()`, `isSelected()`, `click()`, `doubleClick()`.

A cell or a header finds its element again on each call. Thus it stays correct when the grid
recycles its rows. When the row of a cell is not rendered, the cell is absent:
`await assert.harness(grid.cell(5000, 'name')).isAbsent()`.

## Limits

- `scrollToRow`, `resizeBy`, `resizeTo`, `doubleClick` and `press` with modifiers need an in-page driver
  (`@harnessed-ts/ember` or `@harnessed-ts/dom`). The harnessed `Query` API has no scroll,
  pointer drag, double click or modifier keys. All other members work with every driver.
- `width()` reads the `inline-size` of the inline style. The test container scale does not
  change it.
- `resizeBy(dx)` sends `pointerdown`, `pointermove` and `pointerup` on the resize handle.
  `dx` is in CSS px of the viewport.
- `resizeTo(width, steps)` drags the resize handle until the column is `width` CSS px wide, in
  `steps` pointer moves. It reads the scale of the page and the text direction.

## The grid UI harnesses

The harnesses of `@ember-lattice/ui` find each part by its role and accessible name, then by
a data attribute. A part in a grid takes the grid harness as its parent:

```ts
import { ember } from '@harnessed-ts/ember'
import { ColumnMenuHarness, FloatingFilterHarness, GridHarness } from '@ember-lattice/test-support'

const grid = GridHarness.named(ember(), 'Orders')
await FloatingFilterHarness.named(ember(), 'Total', grid).enter('>= 400')
const menu = await ColumnMenuHarness.named(ember(), 'Region', grid).open()
await menu.choose('Pin to end')
```

| Harness                                                   | Component                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| `ConditionFilterHarness.named(env, column, parent?)`      | `TextFilter`, `NumberFilter`, `DateFilter`, the BigInt and typed filters |
| `SetFilterHarness.named(env, column, parent?)`            | `SetFilter`. `BLANKS_ID` is the ID of "(Blanks)".                        |
| `MultiFilterHarness.named(env, column, parent?)`          | `MultiFilter`: `condition()` and `set()`                                 |
| `FloatingFilterHarness.named(env, column, parent?)`       | `FloatingFilter`, `GridFloatingFilter`                                   |
| `GroupFilterHarness`                                      | `GroupFilter`                                                            |
| `AdvancedFilterHarness`                                   | `AdvancedFilterBuilder`: `group(path)` and `condition(path)`             |
| `QuickFilterHarness.named(env, label?, parent?)`          | `QuickFilter`                                                            |
| `ColumnMenuHarness.named(env, column, parent?)`           | `ColumnMenu`, `GridColumnMenu`, and its "Filter…" popover                |
| `MenuHarness`                                             | An open menu: `items()`, `choose(name)`                                  |
| `ContextMenuHarness`                                      | `GridContextMenu`: `openOn(cell)`, `openWithKeys(grid)`                  |
| `SideBarHarness`                                          | `SideBar`: `toggle(panel)`, `columns()`, `filters()`                     |
| `FiltersPanelHarness`                                     | The filters panel of the side bar                                        |
| `ColumnsPanelHarness`                                     | `ColumnsPanel`: `item(label)`, `zone(name)`, `togglePivotMode()`         |
| `ColumnItemHarness`, `DropZoneHarness`, `ZoneChipHarness` | A tree item, a zone, and a column chip in a zone                         |
| `StatusBarHarness`                                        | `StatusBar`: `total()`, `filtered()`, `selected()`                       |
| `FindBarHarness`                                          | `FindBar`: `find(text)`, `matchCount()`, `next()`, `pressEnter()`        |
| `ToolbarHarness`                                          | `Toolbar`: `setDensity(name)`, `quickFilter`                             |
| `EditableHeaderHarness.named(env, column, parent?)`       | `EditableHeader`: `open()`, `type(name)`, `commit()`, `cancel()`         |

The names are the English locale text. With other locale text, a harness that finds a part by
its name does not find it.

### Limits of the UI harnesses

- These members send DOM events in the page, so they need an in-page driver: a key with
  modifiers (`ColumnItemHarness.press`, `ZoneChipHarness.move`), the drags, `pressEnter`,
  `openOn`, `ColumnMenuHarness.open`, `EditableHeaderHarness.openWithKey`, `commit` and
  `cancel`, the `isFocused` reads, `MenuHarness.items()` and all of `StatusBarHarness`.
- The status bar has no role or name, so `StatusBarHarness` reads `.lt-status-bar` in the page.
- A harness made with `named(...)` or `StatusBarHarness.at(...)` keeps the name or the index in
  a private field. `nth()` makes a new instance without it, so make a new harness with `named` or
  `at` for each one.
- The side bar and the columns panel roots have no role. Thus the open tab panel, the zones and
  the "Pivot mode" checkbox are found in the parent scope of the tab list and of the tree.

## Sheet

`SheetHarness.named(env, label, text?)` finds a `LatticeSheet` by the name of its grid. `text`
gives the locale text of the parts when the app changes it, for example `{ formula: 'Formel' }`.
A cell is an A1 ref: `B3` is the cell under the header `B` in the row number 3.

| Member                                                     | Result                                                                   |
| ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| `grid`, `cell(ref)`, `text(ref)`, `select(ref)`            | The `GridHarness`, the `CellHarness` of a ref, the cell text, a click.   |
| `style(ref)`, `hasConditionalFormat(ref)`                  | The computed style of the value, and the conditional format mark.        |
| `formulaBar`, `address()`, `formula()`                     | The combobox, the A1 ref of the active cell, the text in the bar.        |
| `typeInBar(text)`, `pressInBar(key)`, `enterFormula(text)` | Type, press a key, or type and commit.                                   |
| `isHelpOpen()`, `functions()`, `highlightedFunction()`     | The function list: open or not, the signatures, the selected option.     |
| `activeFunction()`, `signatureHint()`                      | The option of `aria-activedescendant`, and the signature of the call.    |
| `tabs()`, `activeTab()`, `switchTo(name)`                  | The sheet tabs.                                                          |
| `addSheet()`, `renameSheet(name, to)`                      | Add a sheet; rename a sheet with a double click on its tab.              |
| `openEditor(ref, key?)`, `edit(ref, text)`                 | Open the editor (Enter or F2), or type a value and press Enter.          |
| `editorValue()`, `editorOptions()`, `isEditorConflict()`   | The open editor: its text, the options of a list validation, a conflict. |
| `typeInEditor(text)`, `commitEditor()`, `cancelEditor()`   | Type into the editor, press Enter, press Escape.                         |
| `span(ref)`, `pinned(ref)`, `hasNote(ref)`, `note()`       | A merge, a frozen pane, the note mark and the note box.                  |
| `isInvalid(ref)`, `waitForInvalid(ref)`                    | The invalid marker of a validation.                                      |
| `peerAt(ref)`, `otherUsers()`, `message()`                 | The cursor, selection and lock of other users, and the live region text. |
| `fill(from, to)`, `paste(ref, text)`, `undo()`, `redo()`   | The fill handle, a paste, Ctrl+Z and Ctrl+Y.                             |
| `scrollTo({ left, top })`                                  | Scrolls the grid, then waits for the render.                             |
| `columnWidth(col)`, `resizeColumn(col, width, steps?)`     | The width of a column (`B`), and a drag of its edge to a width.          |
| `rowHeight(row)`, `cellHeight(ref)`                        | The height of a row (by its number), and of a cell or a merge.           |
| `resizeRow(row, height, steps?)`                           | A drag of the separator on the row header to a height.                   |

## Editing

`GridEditHarness.named(env, label)` is a `GridHarness` with the edit actions of an
`EditController`. It is the one harness for the cell editor. The editor control of a column has
the column header label as its name: use `editor(column)` for a plain input. A composite editor
(a combobox, a calendar) has controls with other names: use the `…InEditor` actions. They work
on the element in the editor that has the focus.

| Member                                                 | Result                                                           |
| ------------------------------------------------------ | ---------------------------------------------------------------- |
| `editor(column)`, `openEditor(row, column, key?)`      | The editor control, and a key on the cell that opens it.         |
| `edit(row, column, value)`                             | Opens the editor, types the value and presses Enter.             |
| `isEditorOpen()`, `editorMode()`, `editorBounds()`     | The open editor: open or not, `cell` or `popup` (or null), box.  |
| `editorState()`, `editorErrors()`                      | The edit state (`data-lt-edit-state`) and the validation errors. |
| `isEditorOffscreen()`, `isEditorFocused(column?)`      | The editor out of the view, and the focus in the editor.         |
| `pressInEditor(key, modifiers?)`, `typeInEditor(text)` | A key, or typed text, on the focused element in the editor.      |
| `clickInEditor(name)`                                  | Focuses and clicks the one control in the editor with this name. |
| `fillDown(modifiers?)`, `fillRight(modifiers?)`        | Ctrl+D and Ctrl+R on the active cell: the keyboard fill.         |
| `isFocused(row, column)`, `isRowHeld(row)`             | The focus on a cell, and a row held for its editor.              |
| `copy()`, `cut()`, `paste(text, at?)`                  | The clipboard. `copy` and `cut` give `{ text, html, handled }`.  |
| `dragFill(row, column)`, `fillHandle()`                | The fill handle.                                                 |
| `extend(key)`, `mouseDown(row, column, modifiers?)`    | Extend the range, or press a cell with Shift or Ctrl.            |
| `rangeCells()`, `cellStyle(row, column)`               | The cells in a range as `row:column`, and a cell style.          |
| `undo()`, `redo({ shift? })`                           | Ctrl+Z, and Ctrl+Y or Ctrl+Shift+Z.                              |
| `editMessage()`, `liveMessage()`                       | The edit and the grid messages of the live region.               |

`RowEditorHarness.named(env, 'Edit row 1')` (or `RowEditorHarness.any(env)`) is the group of a
full-row edit: `field(name)`, `fieldNames()`, `focusedField()`, `fill(name, value)`,
`save(name)`, `cancel(name)` and `errors()`.

## Charts

`ChartHarness.named(env, label)` finds a `LatticeChart`, or the chart of a `RangeChart`, by its
`@label`: `caption()`, `title()`, `description()`, `xTicks()`, `yTicks()`, `seriesCount(kind)`,
`barCount()` and `seriesColors()`. `series()`, `categories()` and `values()` read the data
table of the chart.

`SparklineHarness.inCell(env, grid, row, column)` finds the sparkline of a cell, and
`SparklineHarness.all(env)` finds all sparklines (`count()`, `at(index)`). Each has `role()`,
`label()` and `shape()`: the paths, lines, areas, rects and dots that it draws.

The sheet, editing and chart harnesses read some parts in the page DOM. They need an in-page
driver (`@harnessed-ts/ember` or `@harnessed-ts/dom`).
