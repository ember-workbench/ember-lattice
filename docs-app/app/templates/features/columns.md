# Columns

## Column declarations

Declare each column in the block of the grid with `<g.Column>`. Give each column an `@id` and a
`@label`. The value of a cell is the key `@id` of the row. Give `@field` for a different key, or
`@value` for a function of the row:

```hbs
<LatticeGrid @data={{this.orders}} @label='Orders' as |g|>
  <g.Column @id='id' @label='Order' @size={{80}} />
  <g.Column @id='name' @label='Name' @value={{this.fullName}} />
  <g.Column @id='total' @label='Total' @format={{this.money}} @align='end' @sortable={{true}} />
</LatticeGrid>
```

- `@format` makes the text of a cell, and `@align` aligns it.
- `@cell` is a component for each cell. A `<:cell>` block does the same in the template. Read
  [Grid](/surfaces/grid.md).
- `@headerEnd` is a component in the header cell, after the label. A `<:headerEnd>` block does
  the same.
- `@headerLabel` is a component in place of the label text, for example an editable header. A
  `<:header>` block does the same.
- Other packages add their own args: `@editor` (editing) and `@filter` (the filter UI).

Each arg gives one key of a TanStack column def. [Engine API](/features/engine-api.md) has the
full map.

## Types

LatticeGrid infers the row type from `@data`. Glint then checks `@field` against the keys of the
row, and the row that `@value` gets.

`@ember-lattice/column-types` has built-in column types, for example money, percent and enum.
Each type has a format, a parse and a default filter. Give the type as `@type`. The grid then
shows `type.format(value, @locale)` in each cell of the column. `@format` overrides the type
format. Without `@locale`, the grid uses the owner locale of `setLatticeLocale`.

```ts
import { moneyType } from '@ember-lattice/column-types'

const euro = moneyType({ currency: 'EUR' })
```

```hbs
<LatticeGrid @data={{this.orders}} @label='Orders' @locale='de-DE' as |g|>
  <g.Column @id='total' @label='Total' @type={{euro}} />
</LatticeGrid>
```

`@type` sets only the type. For the sort, the filter and the aggregation of the type, also give
`columnType(type, {})` as `@columnDef`.

## Columns from the data

A grid with no declarations gets one column for each key of its first 10 rows. To choose the
types, make the columns yourself with `autoColumns`, and give the table to the grid. Read
[Engine API](/features/engine-api.md).

```ts
import { autoColumns } from '@ember-lattice/ember'
import { numberType, textType } from '@ember-lattice/column-types'

const columns = autoColumns(rows, { types: [numberType, textType] })
```

## Header groups, pinning and sizes

`<g.ColumnGroup>` gives a group header row over the columns in its block. Pinned columns stay at
the inline start or the inline end when the grid scrolls. Drag the separator at the end of a
header to resize its column. You can also focus the separator and press ArrowLeft or ArrowRight
(10 px).

<Example @name="columns-groups-pinning" @title="Header groups, pinned columns and resize" @fullWidth={{true}} />

- Pinning: give `@pinned='start'` or `@pinned='end'`. The state is
  `columnPinning: { start: [...], end: [...] }`. In RTL, the start is on the right. The grid
  uses one scroll container with `position: sticky` (ADR 0004).
- Sizes: give `@size`, `@minSize` and `@maxSize` in px.
- Resize: give `@resizable={{true}}`. The grid shows a resize handle only on these columns.
- Flex: give a column `@flex` (a share, for example `1` or `2`). The flex columns share the width
  that the other columns leave. The grid sets their sizes again when its width changes, and when
  it gets a new `@table`. A resize of a flex column takes it out of flex only in its own table.
- Auto-size: double-click the separator to size a column to its content.
  `handle.autoSizeColumns()` (from `LatticeGrid.stateHost()`, given to `@stateHost`) sizes all
  columns. Only the rendered rows and columns count.

## Visibility and order

Visibility and order are table state. The grid shows only the visible columns, in the column
order. Give `@hidden={{true}}` to hide a column in the first render. To change the state from
your app, keep it and give it to the grid as `@state`:

<Example @name="columns-visibility-order" @title="Hide columns and change the order" @fullWidth={{true}} />

- Visibility: the `columnVisibility` state, a map of column IDs to booleans. `false` hides a
  column.
- Order: the `columnOrder` state, a list of column IDs. A drag of a header to a different
  header also changes the order.
- `@onStateChange` gets the whole state after each change. Keep the slices that you give in
  `@state`.

The columns panel of `@ember-lattice/ui` gives the user a tree of the columns, with a checkbox
for each one. Read [Grid UI](/features/grid-ui.md).

## Aligned grids

Grids with the same `@aligned` handle have the same horizontal scroll, and the same column
sizes, order and visibility. Use this alignment for a totals grid under a main grid:

```hbs
<LatticeGrid @data={{this.orders}} @label='Orders' @aligned={{this.alignment}} as |g|>
  ...
</LatticeGrid>
<LatticeGrid @data={{this.totals}} @label='Totals' @aligned={{this.alignment}} as |g|>
  ...
</LatticeGrid>
```

Make the handle with `LatticeGrid.alignment()`. The grids align only the column IDs that both
tables have.
