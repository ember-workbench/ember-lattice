# Sheet

`LatticeSheet` is a spreadsheet: A1 headers, a formula bar with function help, sheet tabs,
frozen panes, merges and notes. It is a `LatticeGrid` in the `sheet` preset, so it has the grid
keyboard and range selection.

The example runs IronCalc in a worker. Edit a price or a count: the totals and the sum change.

<Example @name="surfaces-sheet" @title="A sheet with formulas" @fullWidth={{true}} />

## The parts

| Package                           | Use                                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `@ember-lattice/sheet`            | The `Workbook` model: sparse cells, number formats, merges, conditional formats, data validation, notes and named ranges. |
| `@ember-lattice/sheet/surface`    | `LatticeSheet`, and `sheetCellEdit` for the `EditController`.                                                             |
| `@ember-lattice/formula`          | The `FormulaEngine` seam. It parses A1 and R1C1 references for the editor, and stores them by row, column and sheet ID.   |
| `@ember-lattice/formula-ironcalc` | The IronCalc engine (WebAssembly), in the page or in a worker (`createWorkerEngine`).                                     |
| `@ember-lattice/collab`           | `CollabSession`: a shared sheet with presence, cursors and selections.                                                    |

Install them:

```bash
pnpm add @ember-lattice/sheet @ember-lattice/formula @ember-lattice/formula-ironcalc @ember-lattice/editing
```

## Formulas with the mouse

Type `=`, or select a function in the **fx** menu. Then click a cell to add its reference, or drag
across cells to add a range. The next click replaces that reference. Type a comma or an operator to
add another one. It works in the cell editor and in the formula bar, and each reference has a color
in the text and on its cells.

A click after a complete formula saves it and goes to the cell. The save adds the closing brackets
that are missing. The ✓ button saves, and the ✕ button cancels. These controls need `@editing`.

A click adds references to cells on the active sheet. Type a reference to another sheet, a full row
or a full column.

## References by ID

A formula in a `WorkbookDoc` names its cells as `{{column,row}}`, by ID. A range is
`{{c4,r2:c4,r6}}`. The formula bar shows A1 references. Because the stored reference is an ID, it
stays correct when rows and columns move.

## IronCalc

IronCalc is an MIT formula engine in WebAssembly. ADR 0006 has the results: 176 of 178 common
functions, and 99.81% of 71,661 formula cells match Excel. Load it in a worker, so a recalc
never blocks the page. ADR 0017 measured 100,000 formula cells. The median time from an edit to
the paint was 83 ms, with no long task.

IronCalc recalculates the full workbook on each edit. Load a large sheet from a snapshot, not
cell by cell.

## Keyboard and screen readers

The sheet is a group with the name of its grid. Ctrl+D (Cmd+D on a Mac) copies the top row of the
selection into the rows below it. Ctrl+R copies the first column into the columns to its right.
With one row or one column selected, the source is the row above or the column to the left. A
formula moves as it does with the fill handle. A fill is one undo step.

A press outside the grid saves the open editor, for example a press on a tab or on **Add sheet**.
The text goes into the sheet of the editor. The arrow keys on the tabs do the same, because the focus
leaves the grid. A press in the formula bar keeps the edit open: the bar takes the text.

The cell editor and the formula bar are comboboxes with the function list. Escape closes the list,
and the next Escape cancels the edit. In the function menu, use the arrow keys, Home, End or the
first letter of a function.

The cell editor has the cell address as its name. A cell with a value that breaks a validation
has `aria-invalid`, and its description is the validation note. The marks of other users are in
the cell description too, for example "Locked: Ann is editing this cell."

## Collaboration

Give the sheet a `CollabSession` as `@collab`. The server keeps an op log for each document, and
it sends each op to every client. A client shows its own edit at once, then rebases it on the
server ops. Each user has a colour, a cursor and a selection. A paste or a fill is one undo step
for the session.

Drag the edge of a column header to change the column width. The other users see the width
change while you drag: the sheet sends a `resizeCols` op about 10 times each second, and one
op with the final width when you release the pointer. The arrow keys on the edge and a double
click (a fit to the content) send an op too. The whole drag is one undo step. The workbook keeps
the widths in `colSizes` of each sheet, so they load again with the doc (ADR 0035).

Drag the bottom edge of a row number to change the row height. It works as a column resize, with
`resizeRows` ops and `rowSizes`. The arrow keys on the edge change the height, and a double click
gives the row the default height again. A frozen row and a merge use the row heights.

The Node, Rails and Python servers each have a doc server. See
[the collaborative sheet demo](/demos/collab-sheet.md).

## Testing

`@ember-lattice/test-support` has `SheetHarness`. Find the sheet by the name of its grid
(`@label`). A cell is an A1 ref, as the user sees it. The harness reads the formula bar, the
function list, the tabs, the merges and the notes. It also reads the validation marks and the
marks of other users. It types into the editor, fills from the keyboard and pastes, as a user
does. `point('B2')` and `pointRange('B2', 'B4')` click and drag on cells, and `insertFunction('SUM')`
uses the function menu.

```ts
import { ember } from '@harnessed-ts/ember'
import { SheetHarness } from '@ember-lattice/test-support'

const sheet = SheetHarness.named(ember(), 'Budget')
await sheet.edit('C2', '5')
assert.strictEqual(await sheet.text('D2'), '200.00')
await sheet.select('B1')
assert.strictEqual(await sheet.formula(), '=A1*2')
await sheet.switchTo('Data')
```

The engine calculates async. Wait for the engine before you read a cell that it changes.
