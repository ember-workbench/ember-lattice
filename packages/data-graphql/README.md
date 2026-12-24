# @ember-lattice/data-graphql

A Lattice `DataSource` over GraphQL
[Relay connections](https://relay.dev/graphql/connections.htm), for infinite lists. Use it with
the cursor row model.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Use

```ts
import { relayDataSource } from '@ember-lattice/data-graphql'

const source = relayDataSource({
  url: '/graphql',
  query: `query People($first: Int, $after: String, $last: Int, $before: String, $order: String) {
    people(first: $first, after: $after, last: $last, before: $before, order: $order) {
      edges { cursor node { id name } }
      pageInfo { hasNextPage hasPreviousPage startCursor endCursor }
      totalCount
    }
  }`,
  variables: request => ({ order: request.sort[0]?.column }),
  select: data => data.people,
  getRowId: node => node.id,
  capabilities: { sort: true },
})
```

- The adapter POSTs `{ query, variables }` as JSON.
- A range with `after` (or no cursor) sends `first` and `after`. A range with `before` sends
  `last` and `before`. The adapter rejects an offset range.
- The rows are the `node` of each edge.
- `pageInfo.hasNextPage` gives the next cursor (`endCursor`). `pageInfo.hasPreviousPage` gives
  the previous cursor (`startCursor`).
- `totalCount`, when the server sends it, is the count.
- GraphQL has no standard for sort and filter. Map them in `variables`, and set `sort` or
  `filter` in `capabilities`.
- An HTTP error, GraphQL `errors` or a missing connection rejects with `RelayDataSourceError`.
  The row model marks the block failed.

## Capabilities

Default: cursor paging only. Sort, filter, group, aggregate, pivot, count, transactions and push
are all `false`.
