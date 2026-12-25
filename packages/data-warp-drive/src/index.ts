// A Lattice DataSource over WarpDrive requests (plan 5.5). Requests go through the WarpDrive
// RequestManager (or a Store), so records stay in the WarpDrive cache. JSON:API `links.next` and
// `links.prev` are the cursors, and `meta.total` is the count.
import is from '@sindresorhus/is'
import type { RequestManager, Store } from '@warp-drive/core'
import type { RequestInfo } from '@warp-drive/core/types/request'
import type { DataSource, DataSourceCapabilities } from '@ember-lattice/data'
// The protocol types, through the DataSource interface: this package needs no protocol dependency.
type RowsRequest = Parameters<DataSource<unknown>['getRows']>[0]
type RowsResponse<Row> = Awaited<ReturnType<DataSource<Row>['getRows']>>

interface Common<Row> {
  /**
   * Build the first request from the Lattice request: map sort, filter and the range to your
   * API. A cursor range has `limit`; an offset range has `start` and `end`. The next pages use
   * the links of the response, with the method and headers of this request.
   */
  buildRequest(request: RowsRequest): RequestInfo
  /** Default: the `id` of the row. */
  getRowId?(row: Row): string
  /** What the API does. Default: sort, filter and count, with no group, pivot or transactions. */
  capabilities?: Partial<DataSourceCapabilities>
}

export type WarpDriveDataSourceOptions<Row> = Common<Row> &
  (
    | { requestManager: Pick<RequestManager, 'request'> }
    /** With a store, rows are the records of the response document. */
    | { store: Pick<Store, 'request'> }
  )

/** A response document with no `data` array. The row model marks the block failed. */
export class WarpDriveDataSourceError extends Error {
  readonly document: unknown

  constructor(message: string, document: unknown) {
    super(message)
    this.name = 'WarpDriveDataSourceError'
    this.document = document
  }
}

/** A JSON:API link is a URL string, or (JSON:API 1.1) an object with `href`. */
function href(link: unknown): string | undefined {
  if (is.string(link)) return link
  if (is.object(link) && is.string(Reflect.get(link, 'href'))) return Reflect.get(link, 'href')
  return undefined
}

const abortError = () => new DOMException('The request was aborted.', 'AbortError')

const CAPABILITIES: DataSourceCapabilities = {
  sort: true,
  filter: true,
  group: false,
  aggregate: false,
  pivot: false,
  tree: false,
  count: true,
  transactions: false,
  push: false,
}

/** The result of the request, or an abort error at the moment that the signal aborts. */
async function settle<T>(future: Promise<T> & { abort(): void }, signal: AbortSignal): Promise<T> {
  let abort = () => {}
  // `future.abort()` tells the handlers; a handler that ignores it never settles the future.
  const aborted = new Promise<never>((_, reject) => {
    abort = () => {
      future.abort()
      reject(abortError())
    }
  })
  signal.addEventListener('abort', abort, { once: true })
  try {
    return await Promise.race([future, aborted])
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

function cursorOf(
  links: Record<string, unknown> | undefined,
): RowsResponse<unknown>['cursor'] | undefined {
  const next = href(links?.['next'])
  const prev = href(links?.['prev'])
  if (next === undefined && prev === undefined) return undefined
  return { ...(next !== undefined && { next }), ...(prev !== undefined && { prev }) }
}

function toResponse<Row>(content: unknown): RowsResponse<Row> {
  // The document is server data (or a reactive document): check the shape first.
  const data: unknown = is.object(content) ? Reflect.get(content, 'data') : undefined
  if (!is.array(data)) {
    throw new WarpDriveDataSourceError('The response document has no data array.', content)
  }
  const doc = content as { links?: Record<string, unknown>; meta?: Record<string, unknown> }
  const out: RowsResponse<Row> = { rows: data as Row[] }
  const cursor = cursorOf(doc.links)
  if (cursor) out.cursor = cursor
  const total = doc.meta?.['total']
  if (is.safeInteger(total)) out.count = total
  return out
}

export function warpDriveDataSource<Row>(
  options: WarpDriveDataSourceOptions<Row>,
): DataSource<Row> {
  const requester = 'store' in options ? options.store : options.requestManager
  return {
    capabilities: { ...CAPABILITIES, ...options.capabilities },
    getRowId: options.getRowId ?? (row => String(Reflect.get(row as object, 'id'))),
    async getRows(request: RowsRequest, signal: AbortSignal) {
      if (signal.aborted) throw abortError()
      const info = options.buildRequest(request)
      const { range } = request
      const link = 'limit' in range ? (range.before ?? range.after) : undefined
      const future = requester.request<unknown>(link === undefined ? info : { ...info, url: link })
      const { content } = await settle(future, signal)
      return toResponse<Row>(content)
    },
  }
}
