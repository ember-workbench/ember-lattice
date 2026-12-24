// A Lattice DataSource over GraphQL Relay connections, for infinite lists (plan 5.5). The
// connection spec: https://relay.dev/graphql/connections.htm. GraphQL has no standard for sort
// and filter, so a `variables` function maps them for your schema.
import is from '@sindresorhus/is'
import type { DataSource, DataSourceCapabilities } from '@ember-lattice/data'
import type { RowsRequest, RowsResponse } from '@ember-lattice/protocol'

/** A Relay connection. `totalCount` is not in the spec, but many servers give it. */
export interface Connection<Node> {
  edges: ({ cursor: string; node: Node } | null)[]
  pageInfo: {
    hasNextPage: boolean
    hasPreviousPage: boolean
    startCursor?: string | null
    endCursor?: string | null
  }
  totalCount?: number | null
}

export interface RelayDataSourceOptions<Node, Data> {
  /** The GraphQL endpoint. The adapter POSTs `{ query, variables }` as JSON. */
  url: string
  /** The query. It must take `$first`, `$after`, `$last` and `$before`. */
  query: string
  /** The variables for sort, filter and search. The adapter adds the paging variables. */
  variables?(request: RowsRequest): Record<string, unknown>
  /** Find the connection in the `data` of the response. */
  select(data: Data): Connection<Node> | null | undefined
  getRowId(node: Node): string
  headers?: HeadersInit
  /** What the server does. Default: cursor paging only. Set `sort` or `filter` when `variables` maps them. */
  capabilities?: Partial<DataSourceCapabilities>
  /** Default: the global `fetch`. */
  fetch?: typeof fetch
}

/** An HTTP error, GraphQL `errors`, or a response with no connection. The block fails. */
export class RelayDataSourceError extends Error {
  readonly body: unknown

  constructor(message: string, body: unknown) {
    super(message)
    this.name = 'RelayDataSourceError'
    this.body = body
  }
}

/** The Relay paging arguments for a cursor range. */
function pagingVariables(range: RowsRequest['range']): Record<string, unknown> {
  if (!('limit' in range)) {
    throw new RelayDataSourceError('Relay connections page by cursor, not by offset.', range)
  }
  if (range.before !== undefined) return { last: range.limit, before: range.before }
  return range.after === undefined
    ? { first: range.limit }
    : { first: range.limit, after: range.after }
}

export function relayDataSource<Node, Data = unknown>(
  options: RelayDataSourceOptions<Node, Data>,
): DataSource<Node> {
  return {
    capabilities: {
      sort: false,
      filter: false,
      group: false,
      aggregate: false,
      pivot: false,
      tree: false,
      count: false,
      transactions: false,
      push: false,
      ...options.capabilities,
    },
    getRowId: options.getRowId,
    async getRows(request: RowsRequest, signal: AbortSignal) {
      const variables = { ...options.variables?.(request), ...pagingVariables(request.range) }
      const headers = new Headers(options.headers)
      headers.set('accept', 'application/json')
      headers.set('content-type', 'application/json')
      const doFetch = options.fetch ?? globalThis.fetch
      const response = await doFetch(options.url, {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({ query: options.query, variables }),
      })
      const body: unknown = await response.json().catch((error: unknown) => {
        if (signal.aborted) throw error
        return null
      })
      if (!response.ok) throw new RelayDataSourceError(`HTTP ${response.status}`, body)
      // The body is server data: check the shape before the grid reads it.
      if (!is.plainObject(body)) throw new RelayDataSourceError('The response is not JSON.', body)
      if (is.nonEmptyArray(body['errors'])) {
        throw new RelayDataSourceError('The response has GraphQL errors.', body)
      }
      const connection = is.plainObject(body['data']) ? options.select(body['data'] as Data) : null
      if (!connection || !is.array(connection.edges) || !is.plainObject(connection.pageInfo)) {
        throw new RelayDataSourceError('The connection has no edges or pageInfo.', body)
      }
      const edges = connection.edges.filter(is.truthy)
      const { pageInfo } = connection
      const out: RowsResponse<Node> = { rows: edges.map(edge => edge.node).filter(is.truthy) }
      const next = pageInfo.endCursor ?? edges.at(-1)?.cursor
      const prev = pageInfo.startCursor ?? edges[0]?.cursor
      const cursor: RowsResponse['cursor'] = {}
      if (pageInfo.hasNextPage && next) cursor.next = next
      if (pageInfo.hasPreviousPage && prev) cursor.prev = prev
      if (cursor.next !== undefined || cursor.prev !== undefined) out.cursor = cursor
      if (is.number(connection.totalCount)) out.count = connection.totalCount
      return out
    },
  }
}
