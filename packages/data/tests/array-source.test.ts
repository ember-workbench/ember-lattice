import { describe, expect, it } from 'vitest'
import type { AllowList, RowsRequest, Transaction } from '@ember-lattice/protocol'
import { applyTransaction, arrayDataSource } from '../src/array-source.ts'

const allow: AllowList = [
  { name: 'id', type: 'number', key: true, sort: true },
  { name: 'name', type: 'string', sort: true, search: true },
]
type R = { id: number; name: string }
const rows: R[] = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Bob' },
  { id: 3, name: 'Cid' },
]
const req = (start: number, end: number): RowsRequest => ({
  v: 1,
  range: { start, end },
  sort: [{ column: 'name', dir: 'desc' }],
  filter: null,
  group: { by: [], keys: [] },
  aggregate: [],
})

describe('applyTransaction', () => {
  it('adds more rows than a call can take as arguments', () => {
    const add = Array.from({ length: 200_000 }, (_, i) => ({ id: i + 10, name: 'x' }))
    const next = applyTransaction(rows, { v: 1, add, addIndex: 1 }, row => String(row.id))
    expect(next).toHaveLength(200_003)
    expect([next[0]!.id, next[1]!.id, next.at(-1)!.id]).toEqual([1, 10, 3])
  })
})

describe('arrayDataSource', () => {
  it('answers a request with the protocol evaluate', async () => {
    const source = arrayDataSource(rows, allow)
    const res = await source.getRows({ ...req(0, 2), count: true }, new AbortController().signal)
    expect(res.rows.map(r => r.id)).toEqual([3, 2])
    expect(res.count).toBe(3)
    expect(source.getRowId(rows[1]!)).toBe('2')
    expect(source.capabilities.sort).toBe(true)
    expect(source.capabilities.tree).toBe(false)
  })

  it('has the tree capability when the allow-list has a parent column', () => {
    const tree = arrayDataSource(rows, [...allow, { name: 'boss', type: 'number', parent: true }])
    expect(tree.capabilities.tree).toBe(true)
  })

  it('rejects when the signal is aborted', async () => {
    const source = arrayDataSource(rows, allow)
    const controller = new AbortController()
    controller.abort()
    await expect(
      source.getRows({ ...req(0, 1), sort: [] }, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('pushes a transaction to its subscribers and keeps the rows', async () => {
    const source = arrayDataSource(rows, allow)
    const seen: Transaction<R>[] = []
    const stop = source.subscribe!(tx => seen.push(tx))
    source.push({ v: 1, update: [{ id: 2, name: 'Bea' }], add: [{ id: 4, name: 'Dee' }] })
    stop()
    source.push({ v: 1, remove: ['1'] })
    expect(seen).toHaveLength(1)
    expect(source.rows.map(r => r.name)).toEqual(['Bea', 'Cid', 'Dee'])
  })

  it('mutate applies the ops and gives one result for each op', async () => {
    const source = arrayDataSource(rows, allow)
    const result = await source.mutate!([
      { type: 'update', id: '1', changes: { name: 'Ann' } },
      { type: 'remove', id: '9' },
    ])
    expect(result.results).toEqual([
      { status: 'ok', id: '1', row: { id: 1, name: 'Ann' } },
      { status: 'error', id: '9', message: 'no row with id 9' },
    ])
    expect(source.rows[0]).toEqual({ id: 1, name: 'Ann' })
    expect(result.transaction).toEqual({ v: 1, update: [{ id: 1, name: 'Ann' }] })
  })
})

describe('applyTransaction', () => {
  it('removes, updates in place and adds at an index', () => {
    const next = applyTransaction(
      rows,
      {
        v: 1,
        remove: ['1'],
        update: [{ id: 3, name: 'Cy' }],
        add: [{ id: 5, name: 'E' }],
        addIndex: 0,
      },
      r => String(r.id),
    )
    expect(next).toEqual([
      { id: 5, name: 'E' },
      { id: 2, name: 'Bob' },
      { id: 3, name: 'Cy' },
    ])
    expect(rows).toHaveLength(3)
  })
})
