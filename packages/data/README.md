# @ember-lattice/data

Row models for Lattice: client, infinite, cursor, server and viewport, over one `DataSource`
interface, with block caches, transactions and live updates. The design is in
[ADR 0010](https://ember-workbench.dev/lattice/docs/adr/0010-row-models/index.html).

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## A row model on the grid

Give the grid a function that makes the model from its table (ADR 0028). The grid declares the
columns, puts its table in manual mode, and the server sorts, filters and groups the rows:

```ts
import { InfiniteRowModel } from '@ember-lattice/data'
import { fetchDataSource } from '@ember-lattice/data-fetch'

const source = fetchDataSource({ url: '/people/rows', getRowId: row => String(row.id) })
const rows = InfiniteRowModel.forGrid({ source, blockSize: 100, maxBlocks: 10 })
```

```hbs
<LatticeGrid @rowModel={{this.rows}} @features={{this.features}} @label='People' as |g|>
  <g.Column @id='name' @label='Name' @sortable={{true}} />
  <g.Column @id='team' @label='Team' />
</LatticeGrid>
```

In the engine form, make the table with `constructTable` in manual mode (`manualSorting`,
`manualFiltering`, `manualGrouping`), then `new InfiniteRowModel({ source, table })`, and give
the grid `@table` and `@rowModel`. The pivot columns of `ServerRowModel` go after the columns of
the table in both forms.

## Row models

| Model              | Use it for                                                                  |
| ------------------ | --------------------------------------------------------------------------- |
| `loadAllRows`      | Small sets. It loads all rows; give them to `@data` of the grid.            |
| `InfiniteRowModel` | Big flat sets. Offset blocks, an LRU block cache, and abort on fast scroll. |
| `CursorRowModel`   | Lists and deep scroll. Keyset blocks in two directions from an anchor.      |
| `ServerRowModel`   | Server groups, aggregates and pivot. Group rows expand lazily.              |
| `ViewportRowModel` | Live data at a high rate. Only the rows in view, with pushed changes.       |

Each model has `refresh({ purge })`, `retryFailed()`, `applyTransaction(tx)` and
`applyTransactionAsync(tx)`. The async form applies all the transactions of one frame in one
update. `disconnect()` stops the live updates of a viewport model. A grid calls it on a model
that it made with `forGrid`.

## Column filters

A column filter value becomes one filter leaf:

- A string is `contains`.
- A number or a boolean is `eq`.
- An array is `in`.
- `{ op, value }` is that op, for example `{ op: 'between', value: [1, 9] }`.

## A data source

```ts
interface DataSource<Row> {
  capabilities: DataSourceCapabilities
  getRows(request: RowsRequest, signal: AbortSignal): Promise<RowsResponse<Row>>
  subscribe?(onChange: (tx: Transaction<Row>) => void): () => void
  mutate?(ops: RowOp<Row>[]): Promise<MutateResult<Row>>
  getRowId(row: Row): string
}
```

`arrayDataSource(rows, allowList)` is a source over rows in memory, for tests and demos. Its
`push(tx)` sends a transaction to the subscribers, as a server does.

## Block states

A Switchyard machine runs each block: `idle`, `loading`, `loaded`, `stale`, `reloading` and
`failed`. Only the load path uses the machine. Scroll and render read tracked fields.
