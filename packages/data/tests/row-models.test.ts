/// <reference types="ember-source/types" />
// The row models with no grid: the test calls `setRange`, as the grid does after a render.
// Core comes from source: Vitest folds the macros only in core's `.ts` files, not in its dist.
import { describe, expect, it } from 'vitest'
import type { AllowList, RowsRequest, Transaction } from '@ember-lattice/protocol'
import {
  columnFilteringFeature,
  columnGroupingFeature,
  constructTable,
  emberReactivityBindings,
  globalFilteringFeature,
  rowSortingFeature,
  tableFeatures,
} from '../../core/src/index.ts'
import { arrayDataSource } from '../src/array-source.ts'
import { BlockCache } from '../src/block-cache.ts'
import { CursorRowModel } from '../src/cursor.ts'
import { InfiniteRowModel } from '../src/infinite.ts'
import { ServerRowModel } from '../src/server.ts'
import type { DataSource } from '../src/types.ts'

interface Person {
  id: number
  team: string
}

const allow: AllowList = [
  { name: 'id', type: 'number', key: true, sort: true },
  { name: 'team', type: 'string', group: true },
]
const features = tableFeatures({
  coreReactivityFeature: emberReactivityBindings(),
  columnFilteringFeature,
  columnGroupingFeature,
  globalFilteringFeature,
  rowSortingFeature,
})

const people = (count: number, team = (i: number): string => (i % 2 ? 'red' : 'blue')): Person[] =>
  Array.from({ length: count }, (_, id) => ({ id, team: team(id) }))

function tableOf(grouping: string[] = []) {
  return constructTable({
    features,
    columns: ['id', 'team'].map(id => ({ id, header: id, accessorKey: id as keyof Person })),
    data: [] as Person[],
    initialState: { grouping },
  }) as never
}

/** A source that keeps each request, and gives or hides the count. */
function sourceOf(rows: Person[], { count = true } = {}) {
  const inner = arrayDataSource(rows, allow)
  const requests: RowsRequest[] = []
  const source: DataSource<Person> = {
    ...inner,
    capabilities: { ...inner.capabilities, count },
    getRowId: inner.getRowId,
    async getRows(request, signal) {
      requests.push(request)
      const response = await inner.getRows(request, signal)
      if (!count) delete response.count
      return response
    },
  }
  return { inner, requests, source }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 5))

/** The ids of the display rows of a model: null for a row that is not loaded. */
const idsOf = (model: { displayCount: number; rowAt(i: number): unknown }) =>
  Array.from({ length: model.displayCount }, (_, i) => {
    const row = model.rowAt(i) as { original: Person } | undefined
    return row ? row.original.id : null
  })

describe('InfiniteRowModel', () => {
  it('asks for the count again after rows come or go, also when the first block is out of view', async () => {
    const { inner, source } = sourceOf(people(25))
    const model = new InfiniteRowModel({ source, table: tableOf(), blockSize: 10 })
    model.setRange(0, 5)
    await settle()
    expect(model.rowCount).toBe(25)
    model.setRange(20, 25)
    await settle()
    const tx: Transaction<Person> = {
      v: 1,
      add: Array.from({ length: 10 }, (_, i) => ({ id: 25 + i, team: 'red' })),
    }
    inner.push(tx)
    model.applyTransaction(tx)
    await settle()
    // The last block is full now, so its length does not give the count.
    expect(model.rowCount).toBe(35)
    const gone: Transaction<Person> = { v: 1, remove: ['0', '1', '2'] }
    inner.push(gone)
    model.applyTransaction(gone)
    await settle()
    expect(model.rowCount).toBe(32)
  })

  it('asks for the count again when the block that asked failed', async () => {
    const { inner, source } = sourceOf(people(25))
    let isDown = false
    const model = new InfiniteRowModel({
      source: {
        ...source,
        getRows: (request, signal) =>
          isDown ? Promise.reject(new Error('offline')) : source.getRows(request, signal),
      },
      table: tableOf(),
      blockSize: 10,
    })
    model.setRange(0, 5)
    await settle()
    model.setRange(20, 25)
    await settle()
    const tx: Transaction<Person> = {
      v: 1,
      add: Array.from({ length: 10 }, (_, i) => ({ id: 25 + i, team: 'red' })),
    }
    inner.push(tx)
    isDown = true
    model.applyTransaction(tx)
    await settle()
    isDown = false
    model.retryFailed()
    await settle()
    expect(model.rowCount).toBe(35)
  })

  it('finds new rows after the end with a source that gives no count', async () => {
    const { inner, requests, source } = sourceOf(people(15), { count: false })
    const model = new InfiniteRowModel({ source, table: tableOf(), blockSize: 10 })
    model.setRange(0, 15)
    await settle()
    expect(model.rowCount).toBe(15)
    const tx: Transaction<Person> = {
      v: 1,
      add: Array.from({ length: 10 }, (_, i) => ({ id: 15 + i, team: 'red' })),
    }
    inner.push(tx)
    model.applyTransaction(tx)
    await settle()
    // The second block is full now: more rows can come.
    expect(model.rowCount).toBeNull()
    expect(model.displayCount).toBe(30)
    model.setRange(15, 25)
    await settle()
    expect(model.rowCount).toBe(25)
    expect(requests.every(r => r.count === undefined)).toBe(true)
  })

  it('keeps a known count when a full block loads', async () => {
    const { requests, source } = sourceOf(people(30))
    const model = new InfiniteRowModel({ source, table: tableOf(), blockSize: 10 })
    model.setRange(0, 30)
    await settle()
    expect(model.rowCount).toBe(30)
    expect(requests.map(r => r.count)).toEqual([true, undefined, undefined])
  })
})

describe('ServerRowModel', () => {
  it('drops an expanded group after the new end of the groups, whose block does not load again', async () => {
    const { inner, source } = sourceOf(people(5, i => `t${i}`))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 2 })
    model.setRange(0, 5)
    await settle()
    model.toggleGroup(4)
    model.setRange(0, 6)
    await settle()
    expect(model.displayCount).toBe(6)
    model.setRange(0, 1)
    await settle()
    inner.push({ v: 1, remove: ['3', '4'] })
    model.refresh()
    await settle()
    expect(model.displayCount).toBe(3)
  })

  it.each([
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ])(
    'keeps an expanded group that a new group moves, with the blocks in the order %i, %i, %i',
    async (...order) => {
      const { inner, source } = sourceOf(people(5, i => `t${i + 1}`))
      let waiting: Array<() => void> | undefined
      const held: DataSource<Person> = {
        ...source,
        async getRows(request, signal) {
          const response = await source.getRows(request, signal)
          // A source can give the count only to a request that asks for it.
          if (!request.count) delete response.count
          await new Promise<void>(resolve => (waiting ? waiting.push(resolve) : resolve()))
          return response
        },
      }
      const model = new ServerRowModel({
        source: held,
        table: tableOf(['team']),
        blockSize: 2,
      })
      const load = async () => {
        model.setRange(0, model.displayCount)
        await settle()
      }
      await load()
      await load()
      model.toggleGroup(4)
      await load()
      expect(model.displayCount).toBe(6)
      inner.push({ v: 1, add: [{ id: 9, team: 't0' }], addIndex: 0 })
      waiting = []
      model.refresh()
      await load()
      const answers = waiting
      waiting = undefined
      for (const block of order) {
        answers[block]!()
        await settle()
      }
      for (const answer of answers) answer()
      await load()
      // Six groups, then the row of the open one.
      expect(model.displayCount).toBe(7)
      expect(idsOf(model)[6]).toBe(4)
    },
  )

  it('loads the rows of an expanded group again when the group comes back', async () => {
    const { inner, source } = sourceOf(people(6))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 10 })
    const load = async () => {
      model.setRange(0, 10)
      await settle()
    }
    await load()
    model.toggleGroup(0)
    await load()
    inner.push({ v: 1, remove: ['0', '2', '4'] })
    model.refresh()
    await load()
    expect(model.displayCount).toBe(1)
    inner.push({ v: 1, add: [{ id: 8, team: 'blue' }] })
    model.refresh()
    await load()
    const ids = idsOf(model)
    expect(model.displayCount).toBe(3)
    expect(ids).toContain(8)
    expect(ids).not.toContain(0)
  })

  it('loads the rows of an open group again after all its rows went while its row was out of view', async () => {
    const { inner, source } = sourceOf(people(10, i => `t${i}`))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 2 })
    const load = async (start: number, end: number) => {
      model.setRange(start, end)
      await settle()
    }
    await load(0, 5)
    await load(0, 5)
    model.toggleGroup(1)
    await load(0, 6)
    expect(model.displayCount).toBe(11)
    // The row of the group is above the view, and its own row is in the view.
    await load(2, 6)
    inner.push({ v: 1, remove: ['1'] })
    model.refresh()
    await load(2, 6)
    expect(model.displayCount).toBe(9)
    inner.push({ v: 1, add: [{ id: 11, team: 't1' }] })
    model.refresh()
    await load(2, 6)
    await load(0, 6)
    await load(0, 6)
    expect(model.groupAt(1)).toMatchObject({ label: 't1 (1)', expanded: true })
    expect(idsOf(model)[2]).toBe(11)
    expect(model.displayCount).toBe(11)
  })

  it('shows no row while an empty level loads again', async () => {
    const { source } = sourceOf([])
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 2 })
    model.setRange(0, 5)
    await settle()
    expect(model.displayCount).toBe(0)
    model.refresh()
    expect(model.displayCount).toBe(0)
    await settle()
    expect(model.displayCount).toBe(0)
  })

  it('drops an expanded group that the server does not have after a reload', async () => {
    const { inner, source } = sourceOf(people(6))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 10 })
    model.setRange(0, 10)
    await settle()
    expect(model.displayCount).toBe(2)
    model.toggleGroup(0) // blue: 0, 2, 4
    model.setRange(0, 10)
    await settle()
    expect(model.displayCount).toBe(5)
    // The rows of the group are out of view, so its node does not load again.
    model.setRange(0, 1)
    await settle()
    inner.push({ v: 1, remove: ['0', '2', '4'] })
    model.refresh()
    await settle()
    expect(model.displayCount).toBe(1)
    expect(model.groupAt(0)?.label).toBe('red (3)')
    expect(model.rowCount).toBe(1)
  })

  it('asks for the count again after rows come to a group, with its first block out of view', async () => {
    const { inner, source } = sourceOf(people(25, () => 'red'))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 10 })
    model.setRange(0, 5)
    await settle()
    model.toggleGroup(0)
    model.setRange(0, 5)
    await settle()
    expect(model.displayCount).toBe(26)
    model.setRange(21, 26)
    await settle()
    const tx: Transaction<Person> = {
      v: 1,
      route: ['red'],
      add: Array.from({ length: 10 }, (_, i) => ({ id: 25 + i, team: 'red' })),
    }
    inner.push(tx)
    model.applyTransaction(tx)
    await settle()
    expect(model.displayCount).toBe(36)
  })
})

describe('CursorRowModel transactions', () => {
  const paged = async (start?: { after: string }) => {
    const { source } = sourceOf(people(10))
    const model = new CursorRowModel({ source, table: tableOf(), blockSize: 4, start })
    for (let i = 0; i < 6; i++) {
      model.setRange(0, model.displayCount)
      await settle()
    }
    return model
  }

  it('updates and removes rows in place, and adds at an end that is loaded', async () => {
    const model = await paged()
    expect(idsOf(model)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    model.applyTransaction({ v: 1, update: [{ id: 5, team: 'new' }], remove: ['1', '9'] })
    expect(idsOf(model)).toEqual([0, 2, 3, 4, 5, 6, 7, 8])
    expect((model.rowAt(4) as { original: Person }).original.team).toBe('new')
    model.applyTransaction({ v: 1, add: [{ id: 20, team: 'a' }] })
    model.applyTransaction({ v: 1, add: [{ id: 21, team: 'a' }], addIndex: 0 })
    model.applyTransaction({ v: 1, add: [{ id: 22, team: 'a' }], addIndex: 3 })
    expect(idsOf(model)).toEqual([21, 0, 2, 3, 4, 5, 6, 7, 8, 20])
    expect(model.prepended).toBe(1)
  })

  it('does not add at an end with more rows', async () => {
    const { source } = sourceOf(people(10))
    const model = new CursorRowModel({
      source,
      table: tableOf(),
      blockSize: 2,
      start: { after: '[5]' },
    })
    // One load: no end is known.
    model.setRange(1, 1)
    await new Promise<void>(resolve => queueMicrotask(resolve))
    model.applyTransaction({ v: 1, add: [{ id: 20, team: 'a' }] })
    model.applyTransaction({ v: 1, add: [{ id: 21, team: 'a' }], addIndex: 0 })
    await settle()
    expect(idsOf(model)).not.toContain(20)
    expect(idsOf(model)).not.toContain(21)
  })
})

describe('BlockCache.ensure', () => {
  it('loads the blocks of the range, drops the busy blocks outside it, and evicts the oldest', async () => {
    const started: number[] = []
    const aborted: number[] = []
    let hold = false
    const cache = new BlockCache<number>({
      blockSize: 10,
      maxBlocks: 2,
      request: block => ({ start: block.start }) as unknown as RowsRequest,
      fetch: (request, signal) => {
        const { start } = request as unknown as { start: number }
        started.push(start)
        signal.addEventListener('abort', () => aborted.push(start))
        return hold ? new Promise(() => {}) : Promise.resolve({ rows: [start] })
      },
    })
    cache.ensure(0, 15)
    await settle()
    expect(started).toEqual([0, 10])
    cache.ensure(12, 12)
    expect(started).toEqual([0, 10])
    cache.ensure(20, 21)
    await settle()
    // Block 0 is the oldest: block 1 was used after it.
    expect([...cache.blocks.keys()]).toEqual([1, 2])
    hold = true
    cache.ensure(30, 50)
    // The range has two blocks, and both stay above the limit with it.
    expect([...cache.blocks.keys()]).toEqual([3, 4])
    cache.ensure(40, 60)
    expect(aborted).toEqual([30])
    expect([...cache.blocks.keys()]).toEqual([4, 5])
    expect(started).toEqual([0, 10, 20, 30, 40, 50])
  })
})
