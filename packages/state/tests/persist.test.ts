import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { gridState, persistGridState, resolveState, urlStore } from '../src/index.ts'
import type { GridState, StateStore } from '../src/index.ts'
import { makeTable } from './fixtures.ts'

const quiet = { warn: () => {} }
const defaults: GridState = { v: 1, sorting: [], grouping: [] }

describe('resolveState', () => {
  it('URL wins over the personal and the shared view', () => {
    const url = { v: 1, sorting: [{ id: 'a', desc: true }] }
    const personal = { v: 1, grouping: ['p'] }
    expect(resolveState({ url, personal, shared: { v: 1 }, defaults })).toEqual({
      v: 1,
      sorting: [{ id: 'a', desc: true }],
      grouping: [],
    })
  })

  it('a URL with only a sort does not pick up the personal filter', () => {
    const url = { v: 1, sorting: [{ id: 'a', desc: true }] }
    const personal = { v: 1, columnFilters: [{ id: 'b', value: 'x' }] }
    expect(resolveState({ url, personal, defaults }).columnFilters).toBeUndefined()
  })

  it('then the personal view, then the shared view, then the defaults', () => {
    const personal = { v: 1, grouping: ['p'] }
    const shared = { v: 1, grouping: ['s'] }
    expect(resolveState({ personal, shared, defaults }).grouping).toEqual(['p'])
    expect(resolveState({ shared, defaults }).grouping).toEqual(['s'])
    expect(resolveState({ defaults })).toEqual(defaults)
  })
})

function memoryStore(initial?: GridState): StateStore & { saved: GridState[] } {
  let held = initial
  const saved: GridState[] = []
  return {
    saved,
    load: () => held,
    save: (_key, state) => {
      held = state
      saved.push(state)
    },
  }
}

describe('persistGridState', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('applies a sync store at once, before any render', () => {
    const table = makeTable()
    const url = memoryStore({ v: 1, grouping: ['a'] })
    const persist = persistGridState(table, { key: 'k', stores: [url], ...quiet })
    expect(table.atoms.grouping.get()).toEqual(['a'])
    persist.stop()
  })

  it('takes the first store with a state; an async store applies when it resolves', async () => {
    const table = makeTable()
    const server: StateStore = { load: async () => ({ v: 1, grouping: ['s'] }), save: () => {} }
    const persist = persistGridState(table, {
      key: 'k',
      stores: [memoryStore(), server],
      ...quiet,
    })
    expect(table.atoms.grouping.get()).toEqual([])
    await persist.ready
    expect(table.atoms.grouping.get()).toEqual(['s'])
    persist.stop()
  })

  it('saves only the keys that differ from the defaults, after a debounce', async () => {
    const table = makeTable()
    const store = memoryStore()
    const persist = persistGridState(table, { key: 'k', stores: [store], wait: 100, ...quiet })
    table.setSorting([{ id: 'a', desc: false }])
    table.setSorting([{ id: 'b', desc: false }])
    expect(store.saved).toEqual([])
    await vi.advanceTimersByTimeAsync(100)
    expect(store.saved).toEqual([{ v: 1, sorting: [{ id: 'b', desc: false }] }])
    persist.stop()
  })

  it('does not save again when the state is the same, and not after stop()', async () => {
    const table = makeTable()
    const store = memoryStore()
    const persist = persistGridState(table, { key: 'k', stores: [store], ...quiet })
    table.setGrouping(['a'])
    await persist.flush()
    table.setGrouping(['b'])
    table.setGrouping(['a'])
    await persist.flush()
    expect(store.saved).toHaveLength(1)
    table.setGrouping(['c'])
    persist.stop()
    await vi.runAllTimersAsync()
    expect(store.saved).toHaveLength(1)
  })

  it('applies a state that a store pushes (the back button), and does not save it back', async () => {
    const table = makeTable()
    let push: (s: GridState | undefined) => void = () => {}
    const store = {
      ...memoryStore(),
      subscribe: (_k: string, fn: typeof push) => ((push = fn), () => {}),
    }
    const persist = persistGridState(table, { key: 'k', stores: [store], ...quiet })
    push({ v: 1, grouping: ['b'] })
    expect(gridState(table).grouping).toEqual(['b'])
    await persist.flush()
    expect(store.saved).toEqual([])
    push(undefined)
    expect(gridState(table).grouping).toEqual([])
    persist.stop()
  })

  it('a state with no global filter clears the global filter', () => {
    const table = makeTable()
    let push: (s: GridState | undefined) => void = () => {}
    const store = {
      ...memoryStore(),
      subscribe: (_k: string, fn: typeof push) => ((push = fn), () => {}),
    }
    const persist = persistGridState(table, { key: 'k', stores: [store], ...quiet })
    push({ v: 1, globalFilter: 'ada' })
    expect(gridState(table).globalFilter).toBe('ada')
    push(undefined)
    expect(gridState(table).globalFilter).toBeUndefined()
    persist.stop()
  })

  it('goes to the next store when a store throws, and warns', async () => {
    const table = makeTable()
    const warn = vi.fn()
    const throwing: StateStore = {
      load: () => {
        throw new Error('blocked')
      },
      save: () => {
        throw new Error('blocked')
      },
    }
    const next = memoryStore({ v: 1, grouping: ['n'] })
    const persist = persistGridState(table, { key: 'k', stores: [throwing, next], warn })
    expect(table.atoms.grouping.get()).toEqual(['n'])
    table.setGrouping(['m'])
    await persist.flush()
    expect(next.saved).toEqual([{ v: 1, grouping: ['m'] }])
    expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
      'Lattice state: a store did not load "k". Error: blocked',
      'Lattice state: a store did not save "k". Error: blocked',
    ])
    persist.stop()
  })

  it('a store that throws or rejects does not break the grid', async () => {
    const table = makeTable()
    const bad: StateStore = {
      load: () => Promise.reject(new Error('offline')),
      save: () => Promise.reject(new Error('offline')),
    }
    const persist = persistGridState(table, { key: 'k', stores: [bad], ...quiet })
    await persist.ready
    table.setGrouping(['a'])
    await expect(persist.flush()).resolves.toBeUndefined()
    persist.stop()
  })

  it('a slow save ends before the next save of that store starts', async () => {
    const table = makeTable()
    const log: string[] = []
    const release: Array<() => void> = []
    const slow: StateStore = {
      load: () => undefined,
      save: (_key, state) => {
        const name = String(state.grouping)
        log.push(`start ${name}`)
        return new Promise(resolve => release.push(() => (log.push(`end ${name}`), resolve())))
      },
    }
    const fast = memoryStore()
    const persist = persistGridState(table, { key: 'k', stores: [slow, fast], ...quiet })
    table.setGrouping(['a'])
    const first = persist.flush()
    await vi.advanceTimersByTimeAsync(0)
    table.setGrouping(['b'])
    const second = persist.flush()
    await vi.advanceTimersByTimeAsync(0)
    expect(log).toEqual(['start a'])
    expect(fast.saved).toHaveLength(2)
    release.shift()!()
    await first
    await vi.advanceTimersByTimeAsync(0)
    release.shift()!()
    await second
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b'])
    persist.stop()
  })

  it('the routeDidChange echo of its own save does not undo a newer change', async () => {
    const queued: Array<() => void> = []
    const listeners = new Set<() => void>()
    const router = {
      currentRoute: { queryParams: {} as Record<string, unknown> },
      replaceWith({ queryParams }: { queryParams: Record<string, string | null> }) {
        Object.assign(router.currentRoute.queryParams, queryParams)
        for (const fn of listeners) queued.push(fn)
      },
      on: (_event: 'routeDidChange', fn: () => void) => void listeners.add(fn),
      off: (_event: 'routeDidChange', fn: () => void) => void listeners.delete(fn),
    }
    const table = makeTable()
    const persist = persistGridState(table, {
      key: 'k',
      stores: [urlStore({ router, ...quiet })],
      ...quiet,
    })
    table.setGrouping(['a'])
    await persist.flush()
    table.setGrouping(['b'])
    for (const fn of queued.splice(0)) fn()
    expect(table.atoms.grouping.get()).toEqual(['b'])
    persist.stop()
  })

  it('a change by the user before an async store resolves wins over the stored state', async () => {
    const table = makeTable()
    const server: StateStore = { load: async () => ({ v: 1, grouping: ['s'] }), save: () => {} }
    const persist = persistGridState(table, { key: 'k', stores: [server], ...quiet })
    table.setGrouping(['user'])
    await persist.ready
    expect(table.atoms.grouping.get()).toEqual(['user'])
    persist.stop()
  })
})

/** A host that gets its table later, as the `@stateHost` handle of a template-form grid. */
function lateHost() {
  let listener: ((table: ReturnType<typeof makeTable>) => void) | undefined
  const host = {
    read: () => ({}),
    apply: () => {},
    onTable(fn: (table: ReturnType<typeof makeTable>) => void) {
      listener = fn
      return () => (listener = undefined)
    },
  }
  return { host, attach: (table: ReturnType<typeof makeTable>) => listener?.(table) }
}

describe('persistGridState with a state host (the template form)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('applies the stored state when the grid gives the host its table', async () => {
    const { host, attach } = lateHost()
    const store = memoryStore({ v: 1, grouping: ['a'] })
    const persist = persistGridState(host, { key: 'k', stores: [store], ...quiet })
    const table = makeTable()
    attach(table)
    // Before the next render.
    expect(table.atoms.grouping.get()).toEqual(['a'])
    await persist.ready
    table.setGrouping(['b'])
    await vi.advanceTimersByTimeAsync(300)
    expect(store.saved).toEqual([{ v: 1, grouping: ['b'] }])
    persist.stop()
  })

  it('stop() before the table comes stops the wait', async () => {
    const { host, attach } = lateHost()
    const store = memoryStore({ v: 1, grouping: ['a'] })
    const persist = persistGridState(host, { key: 'k', stores: [store], ...quiet })
    persist.stop()
    const table = makeTable()
    attach(table)
    expect(table.atoms.grouping.get()).toEqual([])
    await expect(persist.flush()).resolves.toBeUndefined()
  })
})
