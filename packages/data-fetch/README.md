# @ember-lattice/data-fetch

A Lattice `DataSource` over `fetch` and the Lattice wire protocol.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Use

```ts
import { fetchDataSource } from '@ember-lattice/data-fetch'

const source = fetchDataSource({
  url: '/people/rows',
  method: 'POST', // or 'GET'
  headers: { authorization: `Bearer ${token}` },
  getRowId: row => String(row.id),
})
```

- `POST` sends the `RowsRequest` as the JSON body.
- `GET` sends the `RowsRequest` as JSON in the `q` query parameter.
- The row model gives an `AbortSignal` with each request. A fast scroll aborts old requests.
- An HTTP error, or a body without a `rows` array, rejects with `FetchDataSourceError`. The
  error has `status` and `body`. The row model marks the block failed, and `retryFailed()`
  loads it again.
- Give `capabilities` when your server does less than the full protocol.
- Give `fetch` to use a fetch function other than the global one, for example in a test.
