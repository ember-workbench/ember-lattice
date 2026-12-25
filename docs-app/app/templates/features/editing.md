# Editing

## Cell editing

Make an `EditController`. Give it to the grid as `@editing`. Give each editable column an
`@editor`. The editor is a Formwright control name (`input`, `number`, `date`, `select`,
`checkbox`) or a component. An `<:editor>` block in the declaration also makes an editor.

A column with `@type` (a type of `@ember-lattice/column-types`) can use the editor of its type.
Give it `@editable={{true}}`, and no `@editor`. A `number`
type gets the number control. `date` and `datetime` get the date controls, and `boolean` gets a
checkbox. `enum` gets a select of the type values with the type labels. `text` and `email` get an
input.

`money`, `decimal` and `percent` get a text input with the plain text of the value, with the
decimal sign of the locale (`1234,5` in `de-DE`). The text reads back through the type `parse`
in the same locale, so `1.234` in `de-DE` is 1234. Other types have no default editor. Without
`@parse` on the column, a typed key and a paste read through the type `parse`.

<Example @name="editing-cells" @title="Edit, undo, redo and ranges" @fullWidth={{true}} />

| Key                    | Action                                         |
| ---------------------- | ---------------------------------------------- |
| Enter or F2            | Open the editor on the active cell.            |
| Double click           | Open the editor (see the edit trigger).        |
| A printable key        | Open the editor. The key replaces the value.   |
| Enter (in the editor)  | Save. The active cell moves down.              |
| Tab (in the editor)    | Save. The active cell moves to the inline end. |
| Escape (in the editor) | Cancel. The focus goes back to the cell.       |
| Shift+arrows           | Extend the range.                              |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut and paste the ranges as TSV.         |
| Ctrl+D                 | Fill down: the top row fills the range.        |
| Ctrl+R                 | Fill right: the first column fills the range.  |
| Ctrl+Z                 | Undo.                                          |
| Ctrl+Shift+Z or Ctrl+Y | Redo.                                          |

On macOS, Cmd does the same as Ctrl. Ctrl+D and Ctrl+R are the keyboard path of the fill
handle: the same edit, and one undo step. In a range of one row, Ctrl+D copies the row above.
In a range of one column, Ctrl+R copies the column at the inline start.

- `@editTrigger` on the grid is the pointer action that opens an editor. The values are
  `doubleClick` (the default), `singleClick` or `none` (only the keys). `@editTrigger` on a
  column changes it for that column.
- To open an editor from app code, give the grid a `@stateHost` (`LatticeGrid.stateHost()`).
  Then call `startEditing(rowId, columnId)` on the state host. The cell becomes the active cell,
  scrolls into view, and the editor gets the focus, with any `@editTrigger`. The call gives false
  when the cell is not editable.
- With `@stopEditingWhenCellsLoseFocus`, the edit saves when the focus leaves the editor.
- A component as `@editor` gets `@id`, `@label`, `@value`, `@onChange` and `@invalid`. Put `@id`
  on its input. An `<:editor>` block gets the same values. For a money, decimal or percent type,
  a component gets `@value` as text with the decimal sign of the locale (`1234,5` in German). The
  [custom editors demo](/demos/custom-editors.md) has Joinery editors.
- The editor is in an overlay above the cell, outside `role="grid"`.
- The save is optimistic. The cell shows the new value at once. When the save fails, the value
  goes back, and the edit has no undo step.
- `@schema` on a column validates each value: a typed value, a paste and a fill. Give a
  Standard Schema, for example a Zod schema.
- `@parse` on a column makes a value from the text of a key or a paste.

### Rich select

`RichSelect` is an editor for a long list of values. Give it as `@editor`. Give the values as
`@options`. It is an APG combobox with a listbox:

- The text filters the list. The first match is the value.
- The arrow keys, Home, End, PageUp and PageDown move the value. Enter saves it.
- The list is virtual: only the visible options are in the DOM.
- `@search` on the column loads the values for a text from a server (a promise). The editor
  ignores a late result of an old text.
- `@optionComponent` on the column renders each option. It gets `@option` and `@active`.

With a data source from `@ember-lattice/data`, give its `mutate` in place of `onCellEdit`. The
controller sends one `update` op for each value.

## Ranges, the clipboard and the fill handle

Add `cellSelectionFeature` in `@features`. A press on a cell selects it. Shift and a press extend
the range. Ctrl and a press add a range. Drag the fill handle at the corner of a range to fill
the next cells with the series.

`rangeSummary(table)` gives the `count`, `numericCount`, `sum` and `average` of the selected
cells. The example shows it in the `toolbar` block, which gets the table of the grid.

## Batch edit

Give `batch: true`. The controller stages each edit: the cell shows the new value and has
`data-dirty`. `dirtyCount` is the number of staged values. Call `commitAll()` to save all of them,
or `discard()` to drop them.

<Example @name="editing-batch" @title="Batch edit" @fullWidth={{true}} />

## Full-row edit and popup edit

Give `rowEdit: true` to the controller. Enter or F2 opens one control over each editable cell of
the row. Tab and Shift+Tab move between the fields. Enter validates all fields, and saves the
changed values as one undo step. Escape cancels all fields.

<Example @name="editing-row" @title="Full-row edit" @fullWidth={{true}} />

For popup edit, give a column `@editMode='popup'`. The editor then opens under the cell, not
over it.

After each save, the controller puts a message in `message`, for example `Saved Customer`. The
live region of the grid reads it.

## Testing

`@ember-lattice/test-support` has `GridEditHarness` and `RowEditorHarness`. `GridEditHarness` is
a `GridHarness` with the edit actions: `edit`, `openEditor`, `copy`, `cut`, `paste`,
`dragFill`, `fillDown`, `fillRight`, `undo` and `redo`. The editor control has the column header
label as its name. For a composite editor, `pressInEditor`, `typeInEditor` and `clickInEditor`
work in the open editor. `editorState` and `editorErrors` read it. `RowEditorHarness` is the
group of a full-row edit, named `Edit row N`.

```ts
import { ember } from '@harnessed-ts/ember'
import { GridEditHarness, RowEditorHarness } from '@ember-lattice/test-support'

const grid = GridEditHarness.named(ember(), 'Orders')
await grid.edit(0, 'customer', 'Ada King')
await assert.harness(grid.cell(0, 'customer')).readsAs('Ada King')
await grid.undo()

await grid.openEditor(0, 'customer')
const row = RowEditorHarness.named(ember(), 'Edit row 1')
await row.fill('Total', '500')
await row.save('Total')
```

## Not done yet

- The fill handle with a `@rowModel`.
- A row edit that saves when the focus leaves the row.
