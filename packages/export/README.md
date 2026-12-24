# @ember-lattice/export

Export Lattice grids to CSV, XLSX and PDF. This package is plain TypeScript. It does not import
Ember or `@ember-lattice/core`.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## The model

Each writer reads an `ExportSheet`: the leaf columns, the header group rows, the rows in display
order (each with a group level), and an optional totals row. Each cell has a `value` and the
`text` that the grid shows.

`fromTable(table, options)` makes an `ExportSheet` from a Lattice table. The table type is
structural, so a table with any feature set fits.

| Option         | Default | Effect                                                    |
| -------------- | ------- | --------------------------------------------------------- |
| `visibleOnly`  | `true`  | Only the visible columns, with their header groups.       |
| `selectedOnly` | `false` | Only the selected rows.                                   |
| `formatted`    | `true`  | The cell text comes from `meta.lattice.format`.           |
| `totals`       | `false` | Add a totals row from the column aggregations (`sum`...). |

With `visibleOnly: false`, the sheet has no header group rows.

## CSV

```ts
import { download, fromTable, toCsv } from '@ember-lattice/export'

const csv = toCsv(fromTable(table), { delimiter: ',', bom: true, eol: '\r\n' })
download(new Blob([csv], { type: 'text/csv' }), 'orders.csv')
```

- The quotes follow RFC 4180.
- `safe` is on by default. It puts `'` before text that starts with `=`, `+`, `-`, `@`, a tab or
  a CR, so that a spreadsheet does not run the text as a formula. Number cells do not change.

## XLSX

`toXlsx(sheet, ironcalc)` writes the file through IronCalc. Load `@ironcalc/wasm-xlsx` 0.9.1 and
give the module to the function. The package does not load the engine itself, because the
engine is 2.5 MB.

```ts
const ironcalc = await import('@ironcalc/wasm-xlsx')
await ironcalc.default()
const bytes = toXlsx(fromTable(table), ironcalc)
download(new Blob([bytes]), 'orders.xlsx')
```

- Header groups become merged cells. The header rows are frozen and bold.
- The column widths are the grid widths, in pixels.
- Numbers, booleans and dates are typed cells. A date gets the format `yyyy-mm-dd`, or
  `yyyy-mm-dd hh:mm:ss` when it has a time. The writer uses UTC.
- Text stays text. IronCalc does not parse it as a formula or a number.
- Group rows and the totals row are bold. IronCalc 0.9.1 has no row outline, so the file does
  not keep the group levels.

## PDF

`toPdf(sheet, { pageSize, orientation, title, fontSize })` writes a paged table with pdf-lib.
pdf-lib loads at the first call.

- `pageSize` is `A4` (default), `Letter`, or `[width, height]` in points.
- The header rows repeat on each page.
- The columns keep their grid widths. When the table is wider than the page, all columns shrink
  by the same ratio.
- Text that does not fit is cut with an ellipsis. A column that is too narrow for one letter
  and the ellipsis shows no text.
- The writer uses the standard Helvetica font. It has WinAnsi letters only. Other letters (for
  example CJK) become `?`.

## Download

`download(blob, filename)` gives a file to the browser. It works only in a browser.
