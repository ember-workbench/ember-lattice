# @ember-lattice/ember

Lattice surfaces for Ember: Grid, List, Board and Sheet. Milestone M2 ships the Grid.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## The Grid

`LatticeGrid` shows rows in a grid. It virtualizes the rows and the columns, and it uses the
ARIA grid pattern. The contract is in `docs/prd/2026-12-01-m2-grid-contract/index.html`.

Configure the grid in its template (ADR 0028). Give it the rows as `@data`, and declare one
`g.Column` for each column in its block. The grid makes the table from the declarations:

```gts
import { LatticeGrid } from '@ember-lattice/ember'

<template>
  <LatticeGrid @data={{orders}} @label='Orders' @rowHeight={{32}} @overscan={{4}} as |g|>
    <g.SelectionColumn />
    <g.Column @id='id' @label='Order' @align='end' @sortable={{true}} />
    <g.Column @id='customer' @label='Customer' @sortable={{true}} @resizable={{true}} />
    <g.Column @id='total' @label='Total' @align='end'>
      <:cell as |c|>{{money c.value}}</:cell>
    </g.Column>
  </LatticeGrid>
</template>
```

### Arguments

- `@data`: the rows. The grid makes the table from the declarations in its block. With no
  declarations, it makes one column for each key of the first rows.
- `@table`: a table from `constructTable`, in place of `@data` (the engine form, below).
- `@label` (required): the accessible name of the grid.
- `@features`: more table features, with their row models, for example grouping or filtering.
  The grid has sizing, resizing, sorting, visibility, order, pinning and row selection.
- `@initialState`, `@state` and `@onStateChange`: the table state. `@onStateChange` gets the
  whole state after each change.
- `@tableOptions`: more table options, for a feature that has no arg (`globalFilterFn`).
- `@rowHeight`: the row height in px. When you do not give it, the grid reads the
  `--lt-row-height` CSS property, so the density presets of the theme work.
- `@overscan`: the number of rows outside the view on each side. Default: 4.
- `@getRowId`: the ID of a row. With `@data`, it gets the data row. Default: the table row ID.
- `@onCellActivate`: the grid calls it on Enter or a double click on a data cell, with
  `{ row, column }`.
- `@rowModel`: a row model from `@ember-lattice/data` (infinite, cursor, server or viewport).
  The grid then shows the rows of the model, not `table.getRowModel()`. Rows that are not
  loaded show as skeleton rows. With `@data` or no table, give a function that makes the model
  from the table of the grid: `ServerRowModel.forGrid({ source })`. The grid then gives its
  table the `manual*` options. Contract: `docs/prd/2026-12-01-m2-grid-contract/index.html`,
  section 7.
- `@stateHost`: a handle from `LatticeGrid.stateHost()`. The grid saves and restores the
  scroll offset and the active cell through it. Give the same handle to
  `persistGridState({ host })`. Make it before the grid renders (ADR 0011). With `@data`,
  `host.table` is the table of the grid, and `persistGridState(host, options)` waits for it.

### Blocks

- The default block, or `<:columns>` when the grid has other named blocks: the declarations.
  It yields `g.Column`, `g.ColumnGroup`, `g.SelectionColumn` and `g.RowNumberColumn`.
- `<:cell as |c|>` of a `g.Column`: the content of each cell. `c` has `value`, `text`, `data`
  (the data row), `row`, `column`, `cell` and `state`.
- `<:header>` and `<:headerEnd>` of a `g.Column`: the header content, in place of the label and
  after it. `<:editor>` (with `@ember-lattice/editing`): the editor of the cell.
- `<:toolbar>` and `<:statusBar>`: before and after the grid root. `<:sideBar>`: in the grid
  root. Each gets `{ table, root }`. `<:contextMenu>`: the context menu, with `table`.

### Size

The theme gives `.lt-grid-root` and `.lt-grid` a `block-size` of `100%`. The root must have a
parent with a height, or the grid has no height and cannot virtualize. Give the parent a
height with CSS, or set `block-size` on `.lt-grid-root`. Load the styles of
`@ember-lattice/theme`: the grid needs them for its layout.

### Features

The grid uses each table feature that the table has. A table without a feature does not show
that feature. A column sorts or resizes only with `@sortable={{true}}` or
`@resizable={{true}}`.

- Sorting (`rowSortingFeature`): click a header. Shift+click adds a column to the sort. Enter
  on a header also sorts.
- Column resizing (`columnResizingFeature` and `columnSizingFeature`): the grid shows a
  resize handle only when the table has `columnResizingFeature`. Drag the separator at the
  end of a header, or focus it and push ArrowLeft or ArrowRight (10 px).
- Column order (`columnOrderingFeature`): drag a header to a different header.
- Pinning (`columnPinningFeature`): pinned columns stay at the inline start or the inline end.
  `@pinned='start'` pins a column in the first render.
- Visibility (`columnVisibilityFeature`): the grid shows only the visible columns.
  `@hidden={{true}}` hides a column in the first render.
- Row selection (`rowSelectionFeature`): add `<g.SelectionColumn />`. Space toggles the row,
  Shift+Space selects it, and Ctrl+A selects all rows.
- Header groups: put columns in a `<g.ColumnGroup @id @label>` for a group header row.

### Column options

The args of `g.Column` are the grid options of a column:

- `@field` (the key of the value, default `@id`) or `@value` (a function of the data row).
- `<:cell>`, or `@cell`: a component. It gets `@cell`, `@row`, `@column`, `@value` and
  `@state`.
- `@cellKind`: `'full'` (the default for a block or a component) or `'cheap'`.
- `@format`: a function that gives the text of a cell with no block or component.
- `@align`: `'start'`, `'end'` or `'center'`.
- `@columnDef`: more column def options, for a feature that has no arg.

### Cell state

The grid reuses row elements when you scroll (row slots). A `'full'` cell component is
keyed by its row ID, so the grid makes a new component when a different row comes into the
slot. Thus a `@tracked` field in a full cell goes away when its row leaves the view. Keep
state that must stay in `@state`, the `cell.state` store of the grid:

```gts
class Expand extends Component<LatticeCellSignature> {
  get open() {
    return this.args.state.get('open') === true
  }
  toggle = () => this.args.state.set('open', !this.open)
}
```

In development, the grid warns once (`ember-lattice.full-cells`) when the table has more than
100,000 rows and a column has a `cell` component with `cellKind` not set to `'cheap'`. Each
new row in view then makes new components. The warning does nothing in production builds.

A `'cheap'` cell component is not keyed: it gets a different row when its slot gets a
different row. Use `'cheap'` only for a component with no state of its own.

### The engine form

Make the table yourself with `constructTable` from `@ember-lattice/core`, and give it as
`@table`. Use it for generated columns (the pivot columns, `autoColumns`) and for a table that
two surfaces share. The column options are then in `meta.lattice` of each column def. The guide
page "Engine API" (`features/engine-api.md`) shows it.

```gts
import {
  constructTable,
  emberReactivityBindings,
  rowSelectionFeature,
  tableFeatures,
} from '@ember-lattice/core'
import { LatticeGrid, selectionColumn } from '@ember-lattice/ember'

const table = constructTable({
  features: tableFeatures({
    coreReactivityFeature: emberReactivityBindings(),
    rowSelectionFeature,
  }),
  data: orders,
  columns: [
    selectionColumn(),
    { id: 'id', accessorKey: 'id', header: 'Order', meta: { lattice: { align: 'end' } } },
    { id: 'customer', accessorKey: 'customer', header: 'Customer' },
  ],
})

<template><LatticeGrid @table={{table}} @label='Orders' /></template>
```

### Keyboard

The grid has one tab stop: the active cell. The arrow keys, Home, End, Ctrl+Home, Ctrl+End,
PageUp and PageDown move the active cell. In RTL, ArrowLeft and ArrowRight swap. The active
row stays in the DOM when you scroll it out of the view, so it keeps the focus.

### Large lists

Above 10M px of rows, the grid scales the scroll range (ADR 0003). The wheel and the keys
still move by the same number of rows.

## List and Board

- `LatticeList`: a virtual list with measured heights. See `src/list/README.md`.
- `LatticeBoard`: items in lanes. See `src/board/README.md`.
