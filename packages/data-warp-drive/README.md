# @ember-lattice/data-warp-drive

A Lattice `DataSource` over [WarpDrive](https://warp-drive.io) requests, with JSON:API links
for paging. The records stay in the WarpDrive cache.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Use

```ts
import { warpDriveDataSource } from '@ember-lattice/data-warp-drive'

const source = warpDriveDataSource({
  store, // or: requestManager
  buildRequest: request => ({
    url:
      `/api/people?sort=${request.sort.map(s => (s.dir === 'desc' ? '-' : '') + s.column).join(',')}` +
      `&page[size]=${'limit' in request.range ? request.range.limit : 100}`,
    method: 'GET',
  }),
})
```

- `buildRequest` makes the first request from the Lattice request. Map sort, filter and the
  range to your API there. A cursor range has `limit`. An offset range has `start` and `end`.
- The adapter sends each request through `store.request` or `requestManager.request`.
- `links.next` and `links.prev` of the response are the cursors. The adapter requests the link
  URL for the next page, with the method and headers of the built request. A link can be a
  string or a JSON:API 1.1 link object (`{ href }`).
- `meta.total` is the count.
- The rows are `data` of the response document. With a store, they are records from the
  cache. With a request manager and no cache, they are JSON:API resource objects.
- `getRowId` is the `id` of the row by default. Give your own when ids repeat across types.
- When the row model aborts a block, the adapter aborts the WarpDrive request.
- A document with no `data` array rejects with `WarpDriveDataSourceError`.

## Edits

The adapter has no `mutate`. Save a record with your store, for example with a WarpDrive
`updateRecord` request. The cache updates the record, and the grid row is that same record object.
Lattice does not call WarpDrive request builders, so the adapter needs only
`@warp-drive/core`.

## Capabilities

Default: sort, filter and count. No group, aggregate, pivot, tree, transactions or push.
Give `capabilities` to match what `buildRequest` and your API do.
