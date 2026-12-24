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

/** Cursor paging only: a GraphQL schema has no standard for sort and filter. */
const CAPABILITIES: DataSourceCapabilities = {
  sort: false,
  filter: false,
  group: false,
  aggregate: false,
  pivot: false,
  tree: false,
  count: false,
  transactions: false,
  push: false,
}

/** The POST of one page. */
function postInit(headersInit: HeadersInit | undefined, payload: unknown, signal: AbortSignal) {
  const headers = new Headers(headersInit)
  headers.set('accept', 'application/json')
  headers.set('content-type', 'application/json')
  return { method: 'POST', headers, signal, body: JSON.stringify(payload) }
}

/** The `data` of the response. The body is server data: check the shape before the grid reads it. */
async function readData(response: Response, signal: AbortSignal) {
  const body: unknown = await response.json().catch((error: unknown) => {
    if (signal.aborted) throw error
    return null
  })
  if (!response.ok) throw new RelayDataSourceError(`HTTP ${response.status}`, body)
  if (!is.plainObject(body)) throw new RelayDataSourceError('The response is not JSON.', body)
  if (is.nonEmptyArray(body['errors'])) {
    throw new RelayDataSourceError('The response has GraphQL errors.', body)
  }
  return { body, data: body['data'] }
}

function isConnection<Node>(
  connection: Connection<Node> | null | undefined,
): connection is Connection<Node> {
  return Boolean(connection && is.array(connection.edges) && is.plainObject(connection.pageInfo))
}

type Edge<Node> = NonNullable<Connection<Node>['edges'][number]>

/** The cursors of the next and the previous page: from `pageInfo`, else from the edges. */
function cursorOf<Node>(edges: Edge<Node>[], pageInfo: Connection<Node>['pageInfo']) {
  const next = pageInfo.endCursor ?? edges.at(-1)?.cursor
  const prev = pageInfo.startCursor ?? edges[0]?.cursor
  const cursor: NonNullable<RowsResponse['cursor']> = {}
  if (pageInfo.hasNextPage && next) cursor.next = next
  if (pageInfo.hasPreviousPage && prev) cursor.prev = prev
  return cursor
}

function toResponse<Node>(connection: Connection<Node>): RowsResponse<Node> {
  const edges = connection.edges.filter(is.truthy)
  const out: RowsResponse<Node> = { rows: edges.map(edge => edge.node).filter(is.truthy) }
  const cursor = cursorOf(edges, connection.pageInfo)
  if (cursor.next !== undefined || cursor.prev !== undefined) out.cursor = cursor
  if (is.number(connection.totalCount)) out.count = connection.totalCount
  return out
}

export function relayDataSource<Node, Data = unknown>(
  options: RelayDataSourceOptions<Node, Data>,
): DataSource<Node> {
  return {
    capabilities: { ...CAPABILITIES, ...options.capabilities },
    getRowId: options.getRowId,
    async getRows(request: RowsRequest, signal: AbortSignal) {
      const variables = { ...options.variables?.(request), ...pagingVariables(request.range) }
      const init = postInit(options.headers, { query: options.query, variables }, signal)
      const doFetch = options.fetch ?? globalThis.fetch
      const response = await doFetch(options.url, init)
      const { body, data } = await readData(response, signal)
      const connection = is.plainObject(data) ? options.select(data as Data) : null
      if (!isConnection(connection)) {
        throw new RelayDataSourceError('The connection has no edges or pageInfo.', body)
      }
      return toResponse(connection)
    },
  }
}
