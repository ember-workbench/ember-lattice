# @ember-lattice/ui

Grid chrome for Lattice: filter UIs, the quick filter, the advanced filter builder, the column
menu, the columns tool panel, the side bar, the status bar, the toolbar and find.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Configure the table

Every filter UI writes a protocol `FilterNode` as the column filter value. One filter function,
`node`, applies all of them. Register it, and give each column `@filterFn='node'`:

```ts
import { globalFilterFn, latticeFilterFns } from '@ember-lattice/ui'

const features = tableFeatures({
  columnFilteringFeature,
  columnFacetingFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  filterFns: latticeFilterFns,
  // ...
})
```

```hbs
<LatticeGrid
  @data={{this.orders}}
  @features={{features}}
  @tableOptions={{hash globalFilterFn=globalFilterFn}}
  @label='Orders'
  as |g|
>
  <g.Column @id='customer' @label='Customer' @filterFn='node' @filter='set' />
  <g.Column @id='total' @label='Total' @filterFn='node' @filter='number' />
</LatticeGrid>
```

In the engine form, give the same options to `constructTable({ features, columns, data,
globalFilterFn })`.

Set the filter UI of a column with `@filter` (in the engine form, `meta.latticeUi.filter`):
`text` (the default), `number`,
`date` or `set`.

The quick filter and the advanced filter share the global filter value
(`{ quick, advanced }`). Use `setQuickFilter` and `setAdvancedFilter` to write it, so that one
does not remove the other.

## Components

Each component takes a table or a column as an argument. The app puts it where it must be.

| Component               | Args                  | Pattern                    |
| ----------------------- | --------------------- | -------------------------- |
| `TextFilter`            | `@column`             | Group of form controls     |
| `NumberFilter`          | `@column`             | Group of form controls     |
| `DateFilter`            | `@column`             | Group of form controls     |
| `SetFilter`             | `@column`             | APG listbox (multi-select) |
| `MultiFilter`           | `@column`, `@join`    | Group of form controls     |
| `ColumnFilter`          | `@column`             | The filter from the meta   |
| `FloatingFilter`        | `@column`             | One text input             |
| `QuickFilter`           | `@table`, `@debounce` | Search input               |
| `AdvancedFilterBuilder` | `@table`, `@onApply`  | Form with nested groups    |
| `ColumnMenu`            | `@column`             | APG menu button            |
| `ColumnsPanel`          | `@table`              | APG tree                   |
| `SideBar`               | `@table`              | APG tabs                   |
| `StatusBar`             | `@table`, a block     | Plain text                 |
| `Toolbar`               | `@table`, `@grid`     | Toolbar with a radio group |
| `FindBar`               | `@model`, `@grid`     | Search landmark            |
| `GridColumnMenu`        | `@column` (a slot)    | APG menu button            |
| `GridFloatingFilter`    | `@column` (a slot)    | One text input             |
| `GridContextMenu`       | `@menu`, `<:export>`  | APG menu (context menu)    |

The set filter shows the values in a `LatticeList`, so a long list is virtualized. The floating
filter takes an op prefix for number and date columns: `>= 10`, `< 2024-01-31`.

## Find

`FindModel` searches the text of each visible cell in the row model. `matchAt(rowId, columnId)`
gives `current`, `match` or nothing. Give the model to the grid as `@find`, and the cells get
`data-find-match`. Give the grid handle to `FindBar @grid`, and the grid scrolls to the current
match. The focus stays in the find input.

## On the Grid

The Grid has a slot for each part (contract section 9):

```gts
// Each column: meta: { lattice: { header: GridColumnMenu } }
<LatticeGrid
  @table={{table}}
  @label="Orders"
  @find={{findModel}}
  @stateHost={{handle}}
  @density={{density}}
  @floatingFilter={{GridFloatingFilter}}
>
  <:sideBar><SideBar @table={{table}} /></:sideBar>
  <:contextMenu as |menu|>
    <GridContextMenu @menu={{menu}}>
      <:export as |m|><m.Item @onSelect={{exportCsv}}>Export CSV</m.Item></:export>
    </GridContextMenu>
  </:contextMenu>
</LatticeGrid>
```

- The column menu button in a header is not a tab stop. F2 on the header cell moves the focus to
  it. Escape moves the focus back.
- The context menu opens on a right click, Shift+F10 or the ContextMenu key. It has Copy, Copy
  with headers, Paste, the export slot, the pin items and Group by. Copy and Paste use the async
  Clipboard API.
- Give the toolbar `@onDensityChange`, and give the value to the grid as `@density`.

## Limits

- The engine has no auto-size. The column menu has no auto-size item.
- The engine has no pivot state, and the aggregation function is a column def option. The
  columns panel has a row group zone only. It has no value zone and no pivot zone.
