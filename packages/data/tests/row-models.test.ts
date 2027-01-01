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
  { name: 'id', type: 'number', key: true, sort: true, group: true },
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
      start: { after: '[3]' },
    })
    model.setRange(0, 0)
    // One load: both ends of the block have more rows. The next load is a later task.
    for (let i = 0; i < 50 && model.rowAt(0) === undefined; i++) await Promise.resolve()
    expect(idsOf(model)).toEqual([4, 5, null])
    model.applyTransaction({ v: 1, add: [{ id: 20, team: 'a' }] })
    model.applyTransaction({ v: 1, add: [{ id: 21, team: 'a' }], addIndex: 0 })
    expect(idsOf(model)).toEqual([4, 5, null])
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

describe('a refresh during a load', () => {
  /** A source whose answers have the rows of the time of the request, and wait for `answer`. */
  function held(rows: Person[], options: { count?: boolean } = {}) {
    const { inner, requests, source } = sourceOf(rows, options)
    const waiting: { name: unknown; end: (error?: Error) => void }[] = []
    const slow: DataSource<Person> = {
      ...source,
      async getRows(request, signal) {
        const response = await source.getRows(request, signal)
        const { start = 0 } = request.range as { start?: number }
        await new Promise<void>((resolve, reject) => {
          const end = (error?: Error) => (error ? reject(error) : resolve())
          waiting.push({ name: request.group?.keys[0] ?? start, end })
        })
        return response
      },
    }
    /** Ends the oldest request that waits for the rows from `name`, or for the rows of a group. */
    const answer = async (name: number | string, error?: Error) => {
      await settle()
      const at = waiting.findIndex(w => w.name === name)
      if (at < 0) throw new Error(`No request waits for the rows of ${name}.`)
      waiting.splice(at, 1)[0]!.end(error)
      await settle()
    }
    /** Ends the requests, the oldest first, until no request waits. */
    const answerAll = async () => {
      await settle()
      while (waiting.length) {
        waiting.shift()!.end()
        await settle()
      }
    }
    return { inner, requests, source: slow, answer, answerAll, waiting }
  }
  const add = (id: number, team = 'red'): Transaction<Person> => ({ v: 1, add: [{ id, team }] })
  interface Changes {
    refresh(): void
    applyTransaction(tx: Transaction<Person>): void
  }

  it.each([
    ['refresh', (model: Changes) => model.refresh()],
    ['applyTransaction', (model: Changes) => model.applyTransaction(add(9))],
  ])('%s: the infinite model loads the block again, one time', async (_, change) => {
    const { inner, requests, source, answer, waiting } = held(people(2))
    const model = new InfiniteRowModel({ source, table: tableOf(), blockSize: 10 })
    model.setRange(0, 10)
    await settle()
    inner.push(add(9))
    change(model)
    change(model)
    await answer(0)
    expect(idsOf(model)).toEqual([0, 1])
    expect(model.idle).toBe(false)
    await answer(0)
    expect(idsOf(model)).toEqual([0, 1, 9])
    expect(model.idle).toBe(true)
    expect(requests).toHaveLength(2)
    expect(waiting).toEqual([])
  })

  it('the server model loads the block again', async () => {
    const { inner, source, answer } = held(people(2, () => 'blue'))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 10 })
    model.setRange(0, 10)
    await settle()
    inner.push(add(9))
    model.refresh()
    await answer(0)
    await answer(0)
    expect([0, 1].map(i => model.groupAt(i)?.label)).toEqual(['blue (2)', 'red (1)'])
    expect(model.idle).toBe(true)
  })

  describe.each([
    ['infinite', InfiniteRowModel],
    ['server', ServerRowModel],
  ] as const)('the count of the %s model', (_, Model) => {
    it('stays when an old answer comes after a new one', async () => {
      const { inner, source, answer, answerAll } = held(people(6))
      const model = new Model({ source, table: tableOf(), blockSize: 2 })
      model.setRange(0, 1)
      await answer(0)
      model.setRange(0, 6)
      await settle()
      inner.push({ v: 1, remove: ['5'] })
      model.refresh()
      await answer(0)
      expect(model.rowCount).toBe(5)
      // The end of the rows from before the change: 6 rows.
      await answer(4)
      expect(model.rowCount).toBe(5)
      await answerAll()
      expect(idsOf(model)).toEqual([0, 1, 2, 3, 4])
    })

    it('comes again after an old answer that has the count', async () => {
      const { inner, requests, source, answer } = held(people(4))
      const model = new Model({ source, table: tableOf(), blockSize: 2 })
      model.setRange(0, 1)
      await answer(0)
      model.setRange(2, 4)
      await settle()
      inner.push(add(4))
      inner.push(add(5))
      model.refresh()
      await answer(2)
      expect(model.rowCount).toBe(4)
      await answer(2)
      expect(requests.at(-1)!.count).toBe(true)
      expect(model.rowCount).toBe(6)
    })
  })

  it('more rows can come after an old answer that shows the end, from a source with no count', async () => {
    const { inner, source, answer } = held(people(3), { count: false })
    const model = new InfiniteRowModel({ source, table: tableOf(), blockSize: 2 })
    model.setRange(0, 1)
    await answer(0)
    model.setRange(2, 3)
    await settle()
    inner.push(add(3))
    inner.push(add(4))
    model.refresh()
    await answer(2)
    expect(model.rowCount).toBe(3)
    await answer(2)
    expect(model.rowCount).toBeNull()
    model.setRange(4, 5)
    await answer(4)
    expect(model.rowCount).toBe(5)
  })

  it('an old answer does not move an open group that a new answer shows', async () => {
    const teams = (n: number) => people(n, i => `t${i + 1}`)
    const { inner, source, answer, answerAll } = held(teams(4))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 2 })
    model.setRange(0, 1)
    await answer(0)
    model.setRange(0, 4)
    await answer(2)
    model.toggleGroup(1)
    model.setRange(0, 5)
    await answer('t2')
    expect(model.displayCount).toBe(5)
    // The first block loads with t1 and t2. Then a new group moves t2 to the second block.
    model.refresh()
    await answer(2)
    inner.push(add(9, 't0'))
    model.refresh()
    await answer(2)
    await answer(0)
    await answerAll()
    model.setRange(0, 6)
    await answerAll()
    const labels = [0, 1, 2, 4, 5].map(i => model.groupAt(i)?.label)
    expect(labels).toEqual(['t0 (1)', 't1 (1)', 't2 (1)', 't3 (1)', 't4 (1)'])
    expect(idsOf(model)[3]).toBe(1)
  })

  /** A model whose open group t2 goes to the second block, because the new group t0 is first. */
  async function movedGroup() {
    const source = held(people(4, i => `t${i + 1}`))
    const model = new ServerRowModel({ ...source, table: tableOf(['team']), blockSize: 2 })
    model.setRange(0, 1)
    await source.answer(0)
    model.toggleGroup(1)
    model.setRange(0, 5)
    await source.answerAll()
    source.inner.push(add(9, 't0'))
    model.refresh()
    await settle()
    const loads = () => source.requests.filter(request => request.group?.keys[0] === 't2').length
    return { ...source, model, loads }
  }

  it.each([['t2', 0, 2] as const, [0, 't2', 2] as const, [0, 2, 't2'] as const])(
    'the rows of a group that goes to another block load one time: %s, %s, %s',
    async (...order) => {
      const { model, answer, answerAll, loads } = await movedGroup()
      const before = loads()
      for (const name of order) await answer(name)
      await answerAll()
      expect(loads()).toBe(before)
      expect(model.groupAt(2)?.label).toBe('t2 (1)')
      expect(idsOf(model)[3]).toBe(1)
    },
  )

  it.each([
    ['refresh', (model: Changes) => model.refresh()],
    [
      'applyTransaction',
      (model: Changes) => {
        model.applyTransaction({ ...add(10, 't2'), route: ['t2'] })
        model.applyTransaction(add(10, 't2'))
      },
    ],
  ])('%s while no block shows the group: its rows load again', async (_, change) => {
    const { model, inner, answer, answerAll } = await movedGroup()
    await answer(0)
    // The first block does not have t2 now, and the second block did not load again.
    expect(model.displayCount).toBe(5)
    inner.push(add(10, 't2'))
    change(model)
    await answerAll()
    expect(model.groupAt(2)?.label).toBe('t2 (2)')
    expect(idsOf(model).slice(3, 5)).toEqual([1, 10])
  })

  it('a group that goes and comes back with other rows shows them', async () => {
    const { inner, source } = sourceOf(people(2, i => `t${i + 1}`))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 10 })
    model.setRange(0, 10)
    await settle()
    model.toggleGroup(1)
    await settle()
    expect(idsOf(model)[2]).toBe(1)
    // The app tells only that the groups changed.
    for (const tx of [{ v: 1 as const, remove: ['1'] }, add(7, 't2')]) {
      inner.push(tx)
      model.applyTransaction(tx)
      await settle()
    }
    expect(model.groupAt(1)?.label).toBe('t2 (1)')
    expect(idsOf(model)[2]).toBe(7)
  })

  it('an old answer does not take away an open group after its end', async () => {
    const { inner, source, answer, answerAll } = held(people(5, i => `t${i + 1}`))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 2 })
    model.setRange(0, 1)
    await answer(0)
    model.setRange(0, 6)
    await answerAll()
    model.toggleGroup(4)
    await answerAll()
    expect(model.displayCount).toBe(6)
    // The second block asks while t4 is not there, so it ends with t5. Then t4 comes back, and
    // the third block, which loads first, has t5 again.
    inner.push({ v: 1, remove: ['3'] })
    model.refresh()
    await settle()
    inner.push(add(3, 't4'))
    model.refresh()
    await answer(4)
    await answer(4)
    await answer(2)
    await answerAll()
    expect(model.groupAt(4)?.label).toBe('t5 (1)')
    expect(idsOf(model)[5]).toBe(4)
  })

  it('a group that opens again loads the rows of the open groups in it again', async () => {
    const { inner, requests, source } = sourceOf(people(2, () => 'blue'))
    const model = new ServerRowModel({ source, table: tableOf(['team', 'id']), blockSize: 10 })
    model.setRange(0, 10)
    await settle()
    model.toggleGroup(0)
    await settle()
    model.toggleGroup(1)
    await settle()
    expect(model.displayCount).toBe(4)
    const loads = () => requests.filter(request => request.group?.keys.length === 2).length
    expect(loads()).toBe(1)
    model.toggleGroup(0)
    await settle()
    inner.push({ v: 1, update: [{ id: 0, team: 'blue' }] })
    model.toggleGroup(0)
    await settle()
    expect(model.displayCount).toBe(4)
    expect(loads()).toBe(2)
  })

  it('a load that fails after a refresh stays failed until the retry', async () => {
    const { requests, source, answer } = held(people(2))
    const model = new InfiniteRowModel({ source, table: tableOf(), blockSize: 10 })
    model.setRange(0, 10)
    await settle()
    model.refresh()
    await answer(0, new Error('offline'))
    expect(model.failedAt(0)).toBe(true)
    expect(requests).toHaveLength(1)
    model.retryFailed()
    await answer(0)
    expect(idsOf(model)).toEqual([0, 1])
    expect(requests).toHaveLength(2)
    expect(model.idle).toBe(true)
  })

  it('a block that is out of view does not load again', async () => {
    const { requests, source, answer } = held(people(4, i => (i < 2 ? 'blue' : 'red')))
    const model = new ServerRowModel({ source, table: tableOf(['team']), blockSize: 10 })
    model.setRange(0, 5)
    await answer(0)
    model.toggleGroup(1)
    model.setRange(0, 3)
    await settle()
    // The rows of the group load. Then the first group alone is in view.
    model.setRange(0, 1)
    model.refresh()
    await settle()
    const before = requests.length
    await answer('red')
    expect(requests).toHaveLength(before)
    await answer(0)
    expect(requests).toHaveLength(before)
    expect(model.idle).toBe(true)
  })
})
