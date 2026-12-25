import { describe, expect, it } from 'vitest'
import type { RowsRequest } from '@ember-lattice/protocol'
import { RelayDataSourceError, relayDataSource, type Connection } from '../src/index.ts'

type Person = { id: string; name: string }
type Data = { people: Connection<Person> }

const query = `query People($first: Int, $after: String, $last: Int, $before: String, $order: String) {
  people(first: $first, after: $after, last: $last, before: $before, order: $order) {
    edges { cursor node { id name } }
    pageInfo { hasNextPage hasPreviousPage startCursor endCursor }
    totalCount
  }
}`

const request = (range: RowsRequest['range'], r: Partial<RowsRequest> = {}): RowsRequest => ({
  v: 1,
  range,
  sort: [],
  filter: null,
  group: { by: [], keys: [] },
  aggregate: [],
  ...r,
})

type Call = { url: string; init: RequestInit }

function fakeFetch(body: unknown, status = 200) {
  const calls: Call[] = []
  const fn = (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return Promise.resolve(new Response(JSON.stringify(body), { status }))
  }
  return { calls, fn: fn as typeof fetch }
}

const page = {
  data: {
    people: {
      edges: [
        { cursor: 'c1', node: { id: '1', name: 'Ann' } },
        { cursor: 'c2', node: { id: '2', name: 'Bob' } },
      ],
      pageInfo: { hasNextPage: true, hasPreviousPage: false, startCursor: 'c1', endCursor: 'c2' },
      totalCount: 9,
    },
  },
}

const source = (fetch: typeof globalThis.fetch) =>
  relayDataSource<Person, Data>({
    url: '/graphql',
    query,
    variables: req => (req.sort[0] ? { order: `${req.sort[0].column}_${req.sort[0].dir}` } : {}),
    select: data => data.people,
    getRowId: node => node.id,
    fetch,
  })

const signal = () => new AbortController().signal

describe('relayDataSource', () => {
  it('asks for first/after and gives nodes, cursors and totalCount', async () => {
    const fake = fakeFetch(page)
    const s = signal()
    const res = await source(fake.fn).getRows(
      request({ after: 'c0', limit: 2 }, { sort: [{ column: 'name', dir: 'asc' }] }),
      s,
    )
    expect(res).toEqual({
      rows: [
        { id: '1', name: 'Ann' },
        { id: '2', name: 'Bob' },
      ],
      cursor: { next: 'c2' },
      count: 9,
    })
    const { url, init } = fake.calls[0]!
    expect(url).toBe('/graphql')
    expect(init.method).toBe('POST')
    expect(init.signal).toBe(s)
    expect(JSON.parse(String(init.body))).toEqual({
      query,
      variables: { order: 'name_asc', first: 2, after: 'c0' },
    })
  })

  it('asks for last/before and gives the previous cursor', async () => {
    const fake = fakeFetch({
      data: {
        people: {
          edges: [{ cursor: 'c5', node: { id: '5', name: 'Eve' } }],
          pageInfo: {
            hasNextPage: false,
            hasPreviousPage: true,
            startCursor: 'c5',
            endCursor: 'c5',
          },
        },
      },
    })
    const res = await source(fake.fn).getRows(request({ before: 'c6', limit: 1 }), signal())
    expect(res).toEqual({ rows: [{ id: '5', name: 'Eve' }], cursor: { prev: 'c5' } })
    expect(JSON.parse(String(fake.calls[0]!.init.body)).variables).toEqual({
      last: 1,
      before: 'c6',
    })
  })

  it('with no cursor, asks for the first page', async () => {
    const fake = fakeFetch(page)
    await source(fake.fn).getRows(request({ limit: 50 }), signal())
    expect(JSON.parse(String(fake.calls[0]!.init.body)).variables).toEqual({ first: 50 })
  })

  it('rejects an offset range: Relay connections page by cursor', async () => {
    const fake = fakeFetch(page)
    await expect(source(fake.fn).getRows(request({ start: 0, end: 10 }), signal())).rejects.toThrow(
      /cursor/,
    )
    expect(fake.calls).toHaveLength(0)
  })

  it('rejects GraphQL errors, HTTP errors and a missing connection', async () => {
    const errors = fakeFetch({ errors: [{ message: 'no' }] })
    await expect(source(errors.fn).getRows(request({ limit: 1 }), signal())).rejects.toThrow(
      RelayDataSourceError,
    )
    const http = fakeFetch({}, 502)
    await expect(source(http.fn).getRows(request({ limit: 1 }), signal())).rejects.toThrow(/502/)
    const empty = fakeFetch({ data: { people: null } })
    await expect(source(empty.fn).getRows(request({ limit: 1 }), signal())).rejects.toThrow(/edges/)
  })

  it('rejects a body that is not JSON, and one with no plain data object', async () => {
    const text = (body: string, status = 200) =>
      (() => Promise.resolve(new Response(body, { status }))) as typeof fetch
    const load = (fn: typeof fetch) => source(fn).getRows(request({ limit: 1 }), signal())
    await expect(load(text('<html>'))).rejects.toThrow('The response is not JSON.')
    await expect(load(text('<html>', 500))).rejects.toMatchObject({
      message: 'HTTP 500',
      body: null,
    })
    await expect(load(text('{"data":[]}'))).rejects.toThrow(/edges/)
    await expect(load(text('{"errors":[],"data":null}'))).rejects.toThrow(/edges/)
  })

  it('reads the cursors of the edges when pageInfo has none, and skips null edges', async () => {
    const people = {
      edges: [null, { cursor: 'c2', node: { id: '2', name: 'Bob' } }, null],
      pageInfo: { hasNextPage: true, hasPreviousPage: true, startCursor: null },
      totalCount: null,
    }
    const res = await source(fakeFetch({ data: { people } }).fn).getRows(
      request({ limit: 3 }),
      signal(),
    )
    expect(res).toEqual({ rows: [{ id: '2', name: 'Bob' }], cursor: { next: 'c2', prev: 'c2' } })
  })

  it('gives no cursor when no page is before or after', async () => {
    const people = { edges: [], pageInfo: { hasNextPage: true, hasPreviousPage: false } }
    const res = await source(fakeFetch({ data: { people } }).fn).getRows(
      request({ limit: 3 }),
      signal(),
    )
    expect(res).toEqual({ rows: [] })
  })

  it('skips an edge with a null node, and keeps its cursor', async () => {
    const people = {
      edges: [
        { cursor: 'c1', node: { id: '1', name: 'Ann' } },
        { cursor: 'c2', node: null },
      ],
      pageInfo: { hasNextPage: true, hasPreviousPage: false },
    }
    const res = await source(fakeFetch({ data: { people } }).fn).getRows(
      request({ limit: 2 }),
      signal(),
    )
    expect(res).toEqual({ rows: [{ id: '1', name: 'Ann' }], cursor: { next: 'c2' } })
  })

  it('rejects with the abort reason when the signal aborts during the body', async () => {
    const controller = new AbortController()
    const aborting = (() => {
      const response = new Response('{}')
      response.json = () => {
        controller.abort()
        return Promise.reject(controller.signal.reason)
      }
      return Promise.resolve(response)
    }) as typeof fetch
    await expect(
      source(aborting).getRows(request({ limit: 1 }), controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('says it pages by cursor only', () => {
    expect(source(fakeFetch(page).fn).capabilities).toEqual({
      sort: false,
      filter: false,
      group: false,
      aggregate: false,
      pivot: false,
      tree: false,
      count: false,
      transactions: false,
      push: false,
    })
  })
})
