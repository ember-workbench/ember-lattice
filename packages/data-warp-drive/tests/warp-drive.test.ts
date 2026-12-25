import { describe, expect, it } from 'vitest'
import type * as WarpDrive from '@warp-drive/core'
import type { Context, Handler } from '@warp-drive/core/request'
import type { DataSource } from '@ember-lattice/data'
import { warpDriveDataSource } from '../src/index.ts'

type RowsRequest = Parameters<DataSource<unknown>['getRows']>[0]

// The default WarpDrive build needs the @embroider/macros Babel plugin. The prebuilt `unpkg/dev`
// build is the same code with the macros applied, so it runs in Vitest with no Babel step.
const prebuilt = '@warp-drive/core/unpkg/dev/index'
const { RequestManager } = (await import(/* @vite-ignore */ prebuilt)) as typeof WarpDrive

type Resource = { type: 'person'; id: string; attributes: { name: string } }
const person = (id: string): Resource => ({ type: 'person', id, attributes: { name: `p${id}` } })

/** A RequestManager with one handler that answers from a map of URL to JSON:API document. */
function manager(pages: Record<string, unknown>) {
  const seen: Context['request'][] = []
  const handler: Handler = {
    request<T>(context: Context) {
      seen.push(context.request)
      const doc = pages[context.request.url ?? '']
      if (!doc) return Promise.reject(new Error(`404 ${context.request.url}`))
      return Promise.resolve(doc as T)
    },
  }
  return { seen, requestManager: new RequestManager().use([handler]) }
}

const request = (range: RowsRequest['range']): RowsRequest => ({
  v: 1,
  range,
  sort: [{ column: 'name', dir: 'asc' }],
  filter: null,
  group: { by: [], keys: [] },
  aggregate: [],
})

const buildRequest = (req: RowsRequest) => {
  const size = 'limit' in req.range ? req.range.limit : req.range.end - req.range.start
  return {
    url: `/people?sort=${req.sort[0]!.column}&page[size]=${size}`,
    method: 'GET' as const,
    headers: new Headers({ accept: 'application/vnd.api+json' }),
  }
}

const signal = () => new AbortController().signal

describe('warpDriveDataSource', () => {
  it('issues the built request and reads data, links and meta.total', async () => {
    const { seen, requestManager } = manager({
      '/people?sort=name&page[size]=2': {
        data: [person('1'), person('2')],
        links: { next: '/people?page[after]=2', prev: null },
        meta: { total: 9 },
      },
    })
    const source = warpDriveDataSource<Resource>({ requestManager, buildRequest })
    const res = await source.getRows(request({ limit: 2 }), signal())
    expect(res).toEqual({
      rows: [person('1'), person('2')],
      cursor: { next: '/people?page[after]=2' },
      count: 9,
    })
    expect(seen[0]!.method).toBe('GET')
    expect(source.getRowId(person('7'))).toBe('7')
  })

  it('follows links.next and links.prev as the cursor, with JSON:API link objects', async () => {
    const { seen, requestManager } = manager({
      '/people?page[after]=2': {
        data: [person('3')],
        links: { next: null, prev: { href: '/people?page[before]=3' } },
      },
    })
    const source = warpDriveDataSource<Resource>({ requestManager, buildRequest })
    const res = await source.getRows(
      request({ after: '/people?page[after]=2', limit: 2 }),
      signal(),
    )
    expect(res).toEqual({ rows: [person('3')], cursor: { prev: '/people?page[before]=3' } })
    expect(seen[0]!.url).toBe('/people?page[after]=2')
    // The link request keeps the headers of the built request.
    expect(new Headers(seen[0]!.headers).get('accept')).toBe('application/vnd.api+json')
  })

  it('gives the built request an offset range, for the infinite row model', async () => {
    const { requestManager } = manager({ '/people?sort=name&page[size]=10': { data: [] } })
    const source = warpDriveDataSource<Resource>({ requestManager, buildRequest })
    expect(await source.getRows(request({ start: 0, end: 10 }), signal())).toEqual({ rows: [] })
  })

  it('rejects an error from the handler, and a document with no data array', async () => {
    const { requestManager } = manager({ '/people?sort=name&page[size]=1': { data: null } })
    const source = warpDriveDataSource<Resource>({ requestManager, buildRequest })
    await expect(source.getRows(request({ limit: 5 }), signal())).rejects.toThrow(/404/)
    await expect(source.getRows(request({ limit: 1 }), signal())).rejects.toThrow(/data/)
  })

  it('aborts the WarpDrive request when the signal aborts', async () => {
    const handler: Handler = { request: () => new Promise(() => {}) }
    const requestManager = new RequestManager().use([handler])
    const source = warpDriveDataSource<Resource>({ requestManager, buildRequest })
    const controller = new AbortController()
    const pending = source.getRows(request({ limit: 1 }), controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('rejects before it builds a request when the signal is aborted already', async () => {
    const { seen, requestManager } = manager({})
    let built = 0
    const source = warpDriveDataSource<Resource>({
      requestManager,
      buildRequest: req => {
        built++
        return buildRequest(req)
      },
    })
    await expect(source.getRows(request({ limit: 1 }), AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(built).toBe(0)
    expect(seen).toEqual([])
  })

  it('takes the abort listener off the signal after the request', async () => {
    const { requestManager } = manager({ '/people?sort=name&page[size]=1': { data: [] } })
    const source = warpDriveDataSource<Resource>({ requestManager, buildRequest })
    const s = signal()
    const live = new Set<unknown>()
    s.addEventListener = (_: string, listener: unknown) => void live.add(listener)
    s.removeEventListener = (_: string, listener: unknown) => void live.delete(listener)
    await source.getRows(request({ limit: 1 }), s)
    await expect(source.getRows(request({ limit: 9 }), s)).rejects.toThrow(/404/)
    expect(live.size).toBe(0)
  })

  it('gives both cursors, and no count for a total that is not an integer', async () => {
    const { requestManager } = manager({
      '/people?sort=name&page[size]=1': {
        data: [],
        links: { next: '/n', prev: '/p' },
        meta: { total: '9' },
      },
      '/people?sort=name&page[size]=2': { data: [], links: { next: { href: 5 }, prev: 7 } },
    })
    const source = warpDriveDataSource<Resource>({ requestManager, buildRequest })
    expect(await source.getRows(request({ limit: 1 }), signal())).toEqual({
      rows: [],
      cursor: { next: '/n', prev: '/p' },
    })
    expect(await source.getRows(request({ limit: 2 }), signal())).toEqual({ rows: [] })
  })

  it('reads records from a store document the same way', async () => {
    // A store answers with a reactive document: records in `data`, and the same links and meta.
    const record = { id: '4', name: 'Dee' }
    const store = {
      request: () =>
        Object.assign(
          Promise.resolve({ content: { data: [record], links: {}, meta: { total: 1 } } }),
          { abort() {} },
        ),
    } as unknown as WarpDrive.Store
    const source = warpDriveDataSource<typeof record>({ store, buildRequest })
    expect(await source.getRows(request({ limit: 1 }), signal())).toEqual({
      rows: [record],
      count: 1,
    })
  })
})
