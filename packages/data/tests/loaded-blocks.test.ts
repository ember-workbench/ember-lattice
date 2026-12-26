/// <reference types="ember-source/types" />
// What a row model keeps from each block that loads: the count, the groups and the totals.
// Core comes from source: Vitest folds the macros only in core's `.ts` files, not in its dist.
import { describe, expect, it } from 'vitest'
import type { AllowList, RowsRequest } from '@ember-lattice/protocol'
import {
  columnGroupingFeature,
  constructTable,
  emberReactivityBindings,
  tableFeatures,
} from '../../core/src/index.ts'
import { arrayDataSource } from '../src/array-source.ts'
import { InfiniteRowModel } from '../src/infinite.ts'
import { ServerRowModel } from '../src/server.ts'
import type { DataSource } from '../src/types.ts'

interface Item {
  id: number
  parent: number | null
  team: string
  size: number
}

const features = tableFeatures({
  coreReactivityFeature: emberReactivityBindings(),
  columnGroupingFeature,
})
const allow: AllowList = [
  { name: 'id', type: 'number', key: true, sort: true },
  { name: 'team', type: 'string', group: true },
  { name: 'size', type: 'number', aggregate: ['sum'] },
]
const treeAllow: AllowList = [
  { name: 'id', type: 'number', key: true, sort: true },
  { name: 'parent', type: 'number', parent: true },
  { name: 'team', type: 'string' },
  { name: 'size', type: 'number' },
]
const item = (id: number, team = 'red', parent: number | null = null): Item => ({
  id,
  parent,
  team,
  size: 10 ** id,
})
const items = (count: number) => Array.from({ length: count }, (_, id) => item(id))

function tableOf(grouping: string[] = []) {
  return constructTable({
    features,
    columns: (['id', 'team', 'size'] as const).map(id => ({ id, header: id, accessorKey: id })),
    data: [] as Item[],
    initialState: { grouping },
  }) as never
}

function sourceOf(rows: Item[], allowList = allow) {
  const inner = arrayDataSource(rows, allowList)
  const requests: RowsRequest[] = []
  const source: typeof inner = {
    ...inner,
    getRows(request, signal) {
      requests.push(request)
      return inner.getRows(request, signal)
    },
  }
  return { inner, requests, source }
}

/** The same source, whose answers have no row count. */
const noCount = (source: DataSource<Item>, count = true): DataSource<Item> => ({
  ...source,
  capabilities: { ...source.capabilities, count },
  async getRows(request, signal) {
    const { count: _count, ...response } = await source.getRows(request, signal)
    return response
  },
})

const settle = () => new Promise(resolve => setTimeout(resolve, 5))

describe('ServerRowModel', () => {
  it('keeps the groups of each tree level by the ID of the row', async () => {
    const { source } = sourceOf([item(1), item(2, 'blue', 1), item(3, 'green', 2)], treeAllow)
    const tree = { key: 'id', label: 'team' }
    const model = new ServerRowModel({ source, table: tableOf(), blockSize: 10, tree })
    model.setRange(0, 10)
    await settle()
    model.toggleGroup(0)
    await settle()
    model.toggleGroup(1)
    await settle()
    expect([0, 1, 2].map(i => model.rowAt(i)?.id)).toEqual(['1', '2', '3'])
    expect([0, 1, 2].map(i => model.levelAt(i))).toEqual([1, 2, 3])
    expect(model.groupAt(1)).toEqual({ level: 2, expanded: true, label: 'blue (1)' })
    expect(model.groupAt(2)).toBeUndefined()
  })

  it('takes the total and the pivot columns from the first block of the root only', async () => {
    const rows = [item(0, 'a'), item(1, 'b'), item(2, 'c')]
    const { inner, source } = sourceOf(rows)
    const model = new ServerRowModel({
      source: {
        ...source,
        // Each answer has a total and pivot columns of its own.
        async getRows(request, signal) {
          const response = await source.getRows(request, signal)
          const at = JSON.stringify([request.group?.keys, request.range])
          return {
            ...response,
            total: { size: at } as never,
            pivotColumns: [{ field: at, keys: [null, 'x'], value: 'size' }] as never,
          }
        },
      },
      table: tableOf(['team']),
      blockSize: 2,
    })
    model.setRange(0, 1)
    await settle()
    const first = JSON.stringify([[], { start: 0, end: 2 }])
    model.toggleGroup(0)
    model.setRange(0, 4)
    await settle()
    model.setRange(0, 5)
    await settle()
    expect(inner.rows).toHaveLength(3)
    expect(model.displayCount).toBe(4)
    expect(model.grandTotal).toEqual({ size: first })
    expect(model.totalRow?.id).toBe('total')
    expect(model.addedColumns.map(column => column.header)).toEqual(['(blank) / x'])
    expect(model.pivotColumns?.map(column => column.field)).toEqual([first])
  })

  it('asks for the count again after an answer with no count', async () => {
    const { requests, source } = sourceOf(items(9))
    const model = new ServerRowModel({ source: noCount(source), table: tableOf(), blockSize: 2 })
    model.setRange(0, 1)
    await settle()
    model.setRange(0, 4)
    await settle()
    expect(requests.at(-1)).toMatchObject({ range: { start: 2 }, count: true })
  })

  it.each([
    ['before', 0, 2, 4],
    ['after', 3, 0, 2],
  ])('does not load an open group with no rows %s the view', async (_, group, start, end) => {
    const { inner, requests, source } = sourceOf(['a', 'b', 'c', 'd'].map((t, id) => item(id, t)))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 10 })
    model.setRange(0, 4)
    await settle()
    model.toggleGroup(group)
    model.setRange(0, 5)
    await settle()
    // The app tells the model only about the rows of the group.
    const route = [['a', 'b', 'c', 'd'][group]!]
    inner.push({ v: 1, remove: [String(group)] })
    model.applyTransaction({ v: 1, route, remove: [String(group)] })
    await settle()
    expect(model.displayCount).toBe(4)
    model.setRange(start, end)
    await settle()
    const before = requests.length
    const add = [item(9, route[0])]
    inner.push({ v: 1, add })
    model.applyTransaction({ v: 1, route, add })
    await settle()
    expect(requests).toHaveLength(before)
    model.setRange(0, 4)
    await settle()
    expect(model.rowAt(group + 1)?.original.id).toBe(9)
  })

  it('loads the first block for a view with no rows', async () => {
    const { requests, source } = sourceOf(items(3))
    const model = new ServerRowModel({ source, table: tableOf(), blockSize: 2 })
    model.setRange(0, 0)
    await settle()
    expect(requests.map(request => request.range)).toEqual([{ start: 0, end: 2 }])
  })
})

describe('InfiniteRowModel, a full block with no count', () => {
  it('keeps the count of a source that gives counts', async () => {
    const { inner, source } = sourceOf(items(4))
    let isHeld = false
    let answer = () => {}
    const slow: DataSource<Item> = {
      ...source,
      async getRows(request, signal) {
        const response = await source.getRows(request, signal)
        const isFirst = 'start' in request.range && request.range.start === 0
        if (isHeld && isFirst) await new Promise<void>(resolve => (answer = resolve))
        return response
      },
    }
    const model = new InfiniteRowModel({ source: slow, table: tableOf(), blockSize: 2 })
    model.setRange(0, 4)
    await settle()
    expect(model.rowCount).toBe(4)
    isHeld = true
    inner.push({ v: 1, add: [item(4), item(5)] })
    model.refresh()
    await settle()
    // The second block has no count, and the first block did not answer.
    expect(model.rowCount).toBe(4)
    answer()
    await settle()
    expect(model.rowCount).toBe(6)
  })

  it('lets more rows come at the old end, and does not forget the rows after it', async () => {
    const { inner, source } = sourceOf(items(4))
    const model = new InfiniteRowModel({
      source: noCount(source, false),
      table: tableOf(),
      blockSize: 2,
    })
    model.setRange(0, 4)
    await settle()
    expect([model.rowCount, model.displayCount]).toEqual([null, 6])
    model.setRange(4, 6)
    await settle()
    expect(model.rowCount).toBe(4)
    inner.push({ v: 1, add: [item(4), item(5)] })
    model.setRange(2, 4)
    model.refresh()
    await settle()
    expect([model.rowCount, model.displayCount]).toEqual([null, 6])
    model.setRange(0, 1)
    await settle()
    expect(model.displayCount).toBe(6)
  })
})
