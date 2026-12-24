# @ember-lattice/editing

Cell editing for Lattice: Formwright controls as editors, batch edit, undo and redo, the
clipboard and the fill handle. Range selection is in the Grid (`@ember-lattice/ember`).

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Use

Make an `EditController` and give it to the Grid as `@editing`. Put the table option
`cellSelectionFeature` in the table features, for ranges, the clipboard and the fill handle.

```gts
import { LatticeGrid } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'

const editing = new EditController({
  // Save one value. Update your data, then give the new data to the table.
  onCellEdit: (row, columnId, value) => api.save(row.id, { [columnId]: value }),
})

<template>
  <LatticeGrid @data={{orders}} @label='Orders' @editing={{editing}} as |g|>
    <g.Column @id='customer' @label='Customer' @editor='input' />
    <g.Column @id='total' @label='Total' @editor='number' />
  </LatticeGrid>
</template>
```

A `<:editor as |e|>` block of a column is the editor of its cells, in place of `@editor`.

With a data source from `@ember-lattice/data`, give its `mutate` in place of `onCellEdit`. The
controller sends one `update` op for each value. A result with `status: 'error'` rolls the
value back.

## Column options

Give these as args of `g.Column`. In the engine form, put them in `columnDef.meta.lattice`. A
column with no `editor` and no `<:editor>` block does not edit.

| Arg         | Type                         | Meaning                                                                 |
| ----------- | ---------------------------- | ----------------------------------------------------------------------- |
| `@editor`   | control name or component    | A Formwright control (`input`, `number`, `date`, `select`, `checkbox`). |
| `@schema`   | Standard Schema or validator | Validates each value: a typed value, a paste and a fill.                |
| `@parse`    | `(text: string) => unknown`  | Makes a value from a typed key or a pasted text. Default: the text.     |
| `@options`  | `readonly unknown[]`         | The options of a `select` editor.                                       |
| `@editMode` | `'cell' \| 'popup'`          | `popup`: the editor opens under the cell. Default: `cell`.              |

Any component with the Formwright `ControlSignature` is an editor. Put `@id` on its focusable
element and call `@onChange(value)`.

## Keys

| Key                    | Action                                                       |
| ---------------------- | ------------------------------------------------------------ |
| Enter or F2            | Open the editor on the active cell.                          |
| A printable key        | Open the editor. The key replaces the value.                 |
| Enter (in the editor)  | Validate and save. The active cell moves down.               |
| Tab (in the editor)    | Validate and save. The active cell moves to the inline end.  |
| Escape (in the editor) | Cancel. Focus goes back to the cell.                         |
| Shift+arrows           | Extend the range.                                            |
| Ctrl+A                 | Select all cells.                                            |
| Ctrl+C, Ctrl+X, Ctrl+V | Copy, cut and paste the ranges as TSV (and HTML for a copy). |
| Ctrl+Z                 | Undo.                                                        |
| Ctrl+Shift+Z or Ctrl+Y | Redo.                                                        |

A press on a cell selects it. Shift and a press extend the range. Ctrl and a press add a range.
A press on another cell while the editor is open saves the edit.

## Full-row edit

Give `rowEdit: true`. Enter or F2 opens one Formwright control over each editable cell of the
row. The field of the active cell gets the focus.

- Tab and Shift+Tab move between the fields.
- Enter validates all fields. When all values are valid, it saves the changed values as one undo
  step, and the active cell moves down. When a value is not valid, the row stays open, and each
  error shows with its column name.
- Escape cancels all fields.

## Saves

- Each edit runs an edit machine (Switchyard): `viewing`, `editing`, `validating`, `saving`,
  then `saved` or `failed`. The editor shows the state as `data-lt-edit-state`.
- The save is optimistic. The cell shows the new value at once. When the save fails, the value
  rolls back, `lastError` has the message, and the edit has no undo step.
- A paste, a cut and a fill are one undo step each. A value that the column schema refuses is
  not written.
- `message` has the last result: `Saved Name`, `The save of Name failed: …`, or
  `Pasted 3 cells. 1 value was refused.` The grid live region (`role="status"`) reads it.
- The editor follows its cell when the grid scrolls. When the cell is out of the view, the editor
  is clipped, and its control keeps the focus.

## Batch edit

Give `batch: true`. The edits are staged: the cells show the new values and have `data-dirty`.
`dirtyCount` is the number of staged values. Call `commitAll()` to save all of them, or
`discard()` to drop them.

## Status bar data

`rangeSummary(table)` gives `count`, `numericCount`, `sum` and `average` of the selected cells.
It reads the table, so a template that calls it renders again when the ranges change.

## Not done yet

- The `enum` (real-enums) and `money` editors.
- The fill handle with a `@rowModel`.
- A row edit that saves when the focus leaves the row.
