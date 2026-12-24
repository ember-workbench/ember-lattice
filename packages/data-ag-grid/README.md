# @ember-lattice/data-ag-grid

A Lattice `DataSource` for a server that speaks the AG Grid server-side row model (SSRM)
protocol. Use it to move an AG Grid app to Lattice and keep the server as it is.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Use

```ts
import { agGridDataSource } from '@ember-lattice/data-ag-grid'

// Your AG Grid server function, as it is:
const source = agGridDataSource({
  getRows: ({ request, success, fail }) => {
    api.rows(request).then(success, fail)
  },
  getRowId: row => String(row.id),
  columns, // optional: the allow-list
})

// Or a server that takes the AG Grid request as a JSON POST and sends `LoadSuccessParams`:
const remote = agGridDataSource({ url: '/ssrm', getRowId: row => String(row.id) })
```

## What it translates

- The range: `startRow` and `endRow`. The adapter rejects a cursor range, because AG Grid
  has no cursors. Use the infinite or the server row model, not the cursor model.
- Sort: `sortModel`. The adapter rejects `nulls: 'first'`.
- Groups: `rowGroupCols` and `groupKeys`. The adapter rejects a `null` group key.
- Aggregates: `valueCols` with `aggFunc`. Each aggregate must have `as` equal to its column,
  because AG Grid gives the value under the column id. The row models do this.
- Pivot: `pivotCols`, `valueCols` and `pivotMode`. The adapter splits each
  `pivotResultFields` entry into `pivotColumns`.
- The response: `rowData` is `rows`, `rowCount` is `count` and `grandTotalData` is `total`.
- The adapter rejects quick search (`search`), because the AG Grid request has no field for it.

## Filters

The adapter makes an AG Grid column filter model when it can. Each column must have its own
part of an `and` at the top. A part can be one condition, a list of conditions with one
operator, or an `in` list (a set filter). For other trees, the adapter makes an
`AdvancedFilterModel`.

- A `between` or `inRange` filter becomes two conditions, because the AG Grid `inRange` option
  excludes both ends by default.
- A `not` node has a mapping only around `contains` (`notContains`).
- Give `columns` (the allow-list) to make a date filter for a date column. Without it, the
  adapter finds the filter type from the value.

`toAgGridRequest` and `fromLoadSuccess` are the reverse of `fromAgGrid` and `toAgGrid` in
`@ember-lattice/protocol`. The tests do a round trip through the two pairs.

## Capabilities

Sort, filter, group, aggregate, pivot and count. No tree data, no transactions and no push.
Give `capabilities` when your server does less.
