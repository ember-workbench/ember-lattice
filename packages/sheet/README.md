# @ember-lattice/sheet

The Lattice spreadsheet model: sparse cells, references by ID, formats, merges, conditional
formats, data validation, notes and named ranges. The `Sheet` surface is in
`@ember-lattice/sheet/surface`.

Part of [Lattice](https://ember-workbench.dev/lattice/).

## Use

```ts
import { Workbook } from '@ember-lattice/sheet'

const book = new Workbook(engine, { locale: 'en-US' })
await book.load(doc)
await book.setInput('s1', 'r1', 'c2', '=A1*2') // stored as '={{c1,r1}}*2'
book.sheet('s1').cell('r1', 'c2')?.computed // tracked: a change re-renders only this cell
book.display('s1', 'r1', 'c2') // { text, color } with the cell's number format
```

- `apply(ops)` changes the model at once, then sets the computed values from the engine.
- `setInput` checks data validation. When the value is not valid, the cell keeps its value and
  the result has the note to show.
- `conditionalFormat` gives the style, the color scale fill and the data bar of a cell.
  Formula rules go through `engine.evaluate`.
- `find` and `replace` work on the shown text, and with `formulas: true` on the A1 formula text.
  They never touch the stored ID form.
- `formatValue(value, code, locale)` formats with an Excel format code, for example
  `#,##0.00`, `0%`, `yyyy-mm-dd`, `[Red]` and sections split by `;`.

## The Sheet surface

`LatticeSheet` shows the active sheet of a `Workbook` with `LatticeGrid` in the `sheet` preset.
It has A1 column headers, row numbers, a formula bar with function help, sheet tabs, frozen rows
and columns, merges, notes, data validation and the marks of other users. ADR 0017 has the
decisions.

The surface is not in the package index, because the model must load in Node. Import it from
`@ember-lattice/sheet/surface`.

```gts
import { Workbook } from '@ember-lattice/sheet'
import { LatticeSheet, sheetCellEdit } from '@ember-lattice/sheet/surface'
import { EditController } from '@ember-lattice/editing'

const editing = new EditController({ onCellEdit: sheetCellEdit })

<template>
  <LatticeSheet @workbook={{book}} @label='Budget' @editing={{editing}} @collab={{session}} />
</template>
```

- `@editing` is optional. Without it, the sheet is read-only.
- `@collab` is optional: a `CollabSession` from `@ember-lattice/collab`. With it, cell edits,
  notes and frozen panes go through the session, and Ctrl+Z and Ctrl+Y undo and redo through
  the session. The sheet shows the cursors, selections and soft locks of other users. When
  another user changes the cell in the open editor, an editor with no typed text takes the new
  value. An editor with typed text keeps it, gets `data-conflict` and says so in the live
  region.
- Frozen rows are pinned rows of the grid, and frozen columns are pinned columns. A merge is one
  grid cell with `aria-rowspan` and `aria-colspan`.
- With `@editing`, the mouse writes refs: while a formula is open, a click on a cell adds its ref and
  a drag adds a range. The **fx** menu starts a function. Each ref has a color in the text and on its
  cells.
- The formula bar is a combobox. When the user types a function name after `=`, a list shows
  the matching functions with the signatures from `engine.functions()`. The arrow keys move in
  the list. Enter or Tab puts in the name and `(`. Escape closes the list. In a call, the bar
  shows the signature of that function.
- Give the sheet a container with a height. The theme (`sheet.css`) styles the surface.
- The engine must have `watch`. The surface watches the rows and the columns in view, and the
  frozen panes, when the user scrolls.

## Tests

```sh
volta run --node 24.11.1 npx vitest run packages/sheet
```

The tests use a fake engine. `@ember-lattice/formula` must be built first.
