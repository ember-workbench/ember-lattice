import { describe, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import { decodeState, encodeState, localStore, serverStore, urlStore } from '../src/index.ts'
import type { GridState, SavedView, ViewSource } from '../src/index.ts'
import { gridStateArb } from './arbitraries.ts'

const quiet = { warn: () => {} }

describe('encodeState', () => {
  it('is base64url, and stable for any key order', () => {
    const a = encodeState({ v: 1, sorting: [{ id: 'a', desc: true }], grouping: ['b'] })
    const b = encodeState({ grouping: ['b'], v: 1, sorting: [{ desc: true, id: 'a' }] })
    expect(a).toBe(b)
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it('decode(encode(state)) is the state (property)', () => {
    fc.assert(
      fc.property(gridStateArb, s => {
        expect(decodeState(encodeState(s), quiet)).toEqual(s)
      }),
    )
  })

  it('decodes a state with the names of Object.prototype as keys', () => {
    const warn = vi.fn()
    const text = btoa('{"v":1,"constructor":1,"__proto__":{},"g":["a"]}')
    expect(decodeState(text, { warn })).toEqual({ v: 1, grouping: ['a'] })
    expect(warn.mock.calls.map(([message]) => String(message))).toEqual([
      expect.stringContaining('"constructor"'),
      expect.stringContaining('"__proto__"'),
    ])
  })

  it('decodes bad input to undefined', () => {
    for (const bad of ['', '***', 'bm90IGpzb24', btoa('{"v":"x"}')]) {
      expect(decodeState(bad, quiet)).toBeUndefined()
    }
  })

  it('keeps a typical state short', () => {
    const typical: GridState = {
      v: 1,
      columnOrder: ['name', 'status', 'owner', 'due', 'priority', 'id', 'created', 'tags'],
      sorting: [{ id: 'due', desc: true }],
      columnFilters: [
        { id: 'status', value: 'open' },
        { id: 'owner', value: 'ada' },
      ],
      columnVisibility: { created: false, tags: false, id: false },
      columnSizing: { name: 240, status: 120, due: 140 },
    }
    const size = encodeState(typical).length
    console.info(`typical URL state: ${size} characters`)
    expect(size).toBeLessThan(400)
  })
})

function fakeWindow(href = 'https://app.test/orders?page=2') {
  const listeners = new Set<() => void>()
  const win = {
    location: new URL(href),
    history: {
      state: null,
      replaceState: vi.fn((_s: unknown, _t: string, url: string | URL) => {
        win.location = new URL(String(url))
      }),
    },
    addEventListener: (_type: string, fn: () => void) => void listeners.add(fn),
    removeEventListener: (_type: string, fn: () => void) => void listeners.delete(fn),
    back(href: string) {
      win.location = new URL(href)
      for (const fn of listeners) fn()
    },
  }
  return win
}

describe('urlStore', () => {
  it('without a router, writes one query param through history.replaceState', () => {
    const win = fakeWindow()
    const store = urlStore({ window: win, ...quiet })
    store.save('grid', { v: 1, sorting: [{ id: 'a', desc: false }] })
    expect(win.history.replaceState).toHaveBeenCalledOnce()
    expect(win.location.searchParams.get('page')).toBe('2')
    expect(store.load('grid')).toEqual({ v: 1, sorting: [{ id: 'a', desc: false }] })
  })

  it('removes the param for a state with no key', () => {
    const win = fakeWindow()
    const store = urlStore({ window: win, ...quiet })
    store.save('grid', { v: 1, grouping: ['a'] })
    store.save('grid', { v: 1 })
    expect(win.location.search).toBe('?page=2')
    expect(store.load('grid')).toBeUndefined()
  })

  it('tells a subscriber when the URL changes (back button)', () => {
    const win = fakeWindow()
    const store = urlStore({ window: win, ...quiet })
    const fn = vi.fn()
    const stop = store.subscribe!('grid', fn)
    win.back(`https://app.test/orders?grid=${encodeState({ v: 1, grouping: ['c'] })}`)
    expect(fn).toHaveBeenCalledWith({ v: 1, grouping: ['c'] })
    stop()
    win.back('https://app.test/orders')
    expect(fn).toHaveBeenCalledOnce()
  })

  it('tells a subscriber when the back button gives the state of before a save', () => {
    const first = `https://app.test/orders?grid=${encodeState({ v: 1, grouping: ['a'] })}`
    const win = fakeWindow(first)
    const store = urlStore({ window: win, ...quiet })
    const fn = vi.fn()
    store.subscribe!('grid', fn)
    // The app pushes an entry, and the grid saves a new state there.
    win.location = new URL('https://app.test/orders?tab=2')
    store.save('grid', { v: 1, grouping: ['b'] })
    win.back(first)
    expect(fn.mock.calls).toEqual([[{ v: 1, grouping: ['a'] }]])
  })

  it('with a router, reads currentRoute and writes through replaceWith', () => {
    const router = {
      currentRoute: { queryParams: { grid: encodeState({ v: 1, grouping: ['a'] }) } },
      replaceWith: vi.fn(),
    }
    const store = urlStore({ router, ...quiet })
    expect(store.load('grid')).toEqual({ v: 1, grouping: ['a'] })
    store.save('grid', { v: 1 })
    expect(router.replaceWith).toHaveBeenCalledWith({ queryParams: { grid: null } })
  })
})

describe('localStore', () => {
  it('saves under a prefix and loads the state back', () => {
    const map = new Map<string, string>()
    const storage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    }
    const store = localStore({ storage, prefix: 'app:', ...quiet })
    store.save('orders', { v: 1, grouping: ['a'] })
    expect([...map.keys()]).toEqual(['app:orders'])
    expect(store.load('orders')).toEqual({ v: 1, grouping: ['a'] })
  })

  it('never throws: no storage, a full quota, or bad JSON', () => {
    const throwing = {
      getItem: () => '{bad',
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => {},
    }
    const store = localStore({ storage: throwing, ...quiet })
    expect(() => store.save('k', { v: 1 })).not.toThrow()
    expect(store.load('k')).toBeUndefined()
    const none = localStore({
      storage: () => {
        throw new Error('SecurityError')
      },
      ...quiet,
    })
    expect(() => none.save('k', { v: 1 })).not.toThrow()
    expect(none.load('k')).toBeUndefined()
  })
})

function memorySource(): ViewSource & { views: SavedView[] } {
  let next = 1
  const views: SavedView[] = []
  return {
    views,
    listViews: async () => views.map(v => ({ ...v })),
    saveView: async view => {
      const at = views.findIndex(v => v.id === view.id)
      const saved = { ...view, id: view.id ?? `v${next++}` }
      if (at >= 0) views[at] = saved
      else views.push(saved)
      return saved
    },
    deleteView: async id => {
      const at = views.findIndex(v => v.id === id)
      if (at >= 0) views.splice(at, 1)
    },
  }
}

describe('serverStore', () => {
  it('save() writes the personal view only; shared needs an explicit saveView', async () => {
    const source = memorySource()
    const store = serverStore(source, quiet)
    await store.save('orders', { v: 1, grouping: ['a'] })
    expect(source.views).toMatchObject([{ key: 'orders', scope: 'personal', name: 'Default' }])
    await store.saveView('orders', { name: 'Default', scope: 'shared', state: { v: 1 } })
    expect(source.views.map(v => v.scope)).toEqual(['personal', 'shared'])
  })

  it('load() gives the personal view, then the shared view', async () => {
    const source = memorySource()
    const store = serverStore(source, quiet)
    await store.saveView('orders', {
      name: 'Default',
      scope: 'shared',
      state: { v: 1, grouping: ['s'] },
    })
    expect(await store.load('orders')).toEqual({ v: 1, grouping: ['s'] })
    expect(await store.loadLayers('orders')).toEqual({
      shared: { v: 1, grouping: ['s'] },
      personal: undefined,
    })
    await store.save('orders', { v: 1, grouping: ['p'] })
    expect(await store.load('orders')).toEqual({ v: 1, grouping: ['p'] })
  })

  it('does not write over a locked view unless the call sets locked', async () => {
    const source = memorySource()
    const store = serverStore(source, quiet)
    await store.saveView('orders', {
      name: 'Default',
      scope: 'personal',
      locked: true,
      state: { v: 1 },
    })
    await store.save('orders', { v: 1, grouping: ['x'] })
    expect(source.views[0]!.state).toEqual({ v: 1 })
    await expect(
      store.saveView('orders', {
        name: 'Default',
        scope: 'personal',
        state: { v: 1, grouping: ['y'] },
      }),
    ).rejects.toThrow(/locked/)
    await store.saveView('orders', {
      name: 'Default',
      scope: 'personal',
      locked: false,
      state: { v: 1 },
    })
    expect(source.views[0]!.locked).toBe(false)
  })

  it('lists and deletes views for one key', async () => {
    const source = memorySource()
    const store = serverStore(source, quiet)
    const a = await store.saveView('orders', { name: 'Late', scope: 'shared', state: { v: 1 } })
    await store.saveView('people', { name: 'All', scope: 'shared', state: { v: 1 } })
    expect((await store.listViews('orders')).map(v => v.name)).toEqual(['Late'])
    await store.deleteView(a.id)
    expect(await store.listViews('orders')).toEqual([])
  })
})
