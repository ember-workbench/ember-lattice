import is from '@sindresorhus/is'
import { applyGridState, gridState, TABLE_KEYS } from './grid-state.ts'
import type { GridState, GridStateHost, TableLike } from './grid-state.ts'
import { consoleWarn, sameJson } from './internal.ts'
import type { StateStore } from './stores.ts'

export interface StateLayers {
  url?: GridState
  personal?: GridState
  shared?: GridState
  /** The column defaults: the state of the grid before any store loads. */
  defaults: GridState
}

/**
 * The state to show. The first layer that is there wins as a whole: URL, then the personal
 * view, then the shared view. Its missing keys come from the defaults, never from a lower
 * layer, so a shared link shows the same grid to each person.
 */
export function resolveState({ url, personal, shared, defaults }: StateLayers): GridState {
  return { ...defaults, ...(url ?? personal ?? shared) }
}

/** The keys of `state` that differ from `defaults`. A store keeps only these. */
export function withoutDefaults(state: GridState, defaults: GridState): GridState {
  const record = defaults as unknown as Record<string, unknown>
  return Object.fromEntries(
    Object.entries(state).filter(
      ([key, value]) => key === 'v' || !(key in record) || !sameJson(value, record[key]),
    ),
  ) as unknown as GridState
}

export interface PersistOptions {
  /** The name of this grid's state in each store (the query param, for the URL store). */
  key: string
  /** The stores, highest precedence first: for example URL, localStorage, server. */
  stores: StateStore[]
  /** The Grid, for its own keys (scroll offset and active cell). */
  host?: GridStateHost
  /** The milliseconds to wait after the last change before a save. The default is 300. */
  wait?: number
  warn?: (message: string) => void
}

export interface Persistence {
  /** Resolves when the load is done, also when an async store gave the state. */
  ready: Promise<void>
  /** Saves a pending change now. */
  flush(): Promise<void>
  /** Stops all saves and subscriptions. Call it when the grid goes away. */
  stop(): void
}

type Loaded = GridState | undefined

/**
 * A state host that gets its table later: the `@stateHost` handle of a grid in the template
 * form (ADR 0028). The grid makes its table in its first render, and gives it to the handle.
 */
export interface TableHost extends GridStateHost {
  /** Calls `listener` with the table when the grid has it. Returns a function that stops it. */
  onTable(listener: (table: TableLike) => void): () => void
}

const isTableHost = (target: TableLike | TableHost): target is TableHost =>
  is.function((target as Partial<TableHost>).onTable)

/**
 * Loads the state of `table` from the first store that has one, and saves each change to all
 * stores after a debounce. Call it before the grid renders: a sync store (URL, localStorage)
 * then applies before the first read of the table, and an async store applies when it
 * resolves. No save runs during a render, because each save waits for a timer.
 *
 * In the template form, give the `@stateHost` handle in place of the table. The handle gets the
 * table when the grid makes it, after its first render and before the first paint; a sync store
 * applies then. The handle is also the host of the scroll and the active cell.
 */
export function persistGridState(
  target: TableLike | TableHost,
  options: PersistOptions,
): Persistence {
  if (!isTableHost(target)) return persistTable(target, options)
  let inner: Persistence | undefined
  let stopped = false
  let done: () => void = () => {}
  const ready = new Promise<void>(resolve => (done = resolve))
  const stopWaiting = target.onTable(table => {
    if (stopped || inner) return
    inner = persistTable(table, { ...options, host: options.host ?? target })
    void inner.ready.then(done)
  })
  return {
    ready,
    flush: () => inner?.flush() ?? Promise.resolve(),
    stop() {
      stopped = true
      stopWaiting()
      inner?.stop()
      done()
    },
  }
}

type Warn = (message: string) => void

/** The state of the first store that has one. A store that fails gives a warning. */
function loadFirst(key: string, stores: StateStore[], warn: Warn): Loaded | Promise<Loaded> {
  const failed = (error: unknown) =>
    warn(`Lattice state: a store did not load "${key}". ${String(error)}`)
  const loadFrom = (index: number): Loaded | Promise<Loaded> => {
    const store = stores[index]
    if (!store) return undefined
    let result: Loaded | Promise<Loaded>
    try {
      result = store.load(key)
    } catch (error) {
      failed(error)
      return loadFrom(index + 1)
    }
    if (!is.promise(result)) return result ?? loadFrom(index + 1)
    return result.then(
      state => state ?? loadFrom(index + 1),
      (error: unknown) => {
        failed(error)
        return loadFrom(index + 1)
      },
    )
  }
  return loadFrom(0)
}

/** Saves a state to all the stores. */
function saver(key: string, stores: StateStore[], warn: Warn) {
  // One queue for each store: a slow save must not end after a newer one and win.
  const queues = stores.map(() => Promise.resolve())
  return (state: GridState) =>
    Promise.all(
      stores.map(
        (store, index) =>
          (queues[index] = queues[index]!.then(() => store.save(key, state)).catch(
            (error: unknown) => {
              warn(`Lattice state: a store did not save "${key}". ${String(error)}`)
            },
          )),
      ),
    )
}

function persistTable(table: TableLike, options: PersistOptions): Persistence {
  const { key, stores, host, wait = 300, warn = consoleWarn } = options
  // A slice with no value, such as `globalFilter`, is a default too: a state without it clears it.
  const unset = Object.fromEntries(
    TABLE_KEYS.filter(slice => slice in table.atoms).map(slice => [slice, undefined]),
  )
  const defaults: GridState = { ...unset, ...gridState(table, host) }
  const current = () => withoutDefaults(gridState(table, host), defaults)
  let last = current()
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  const apply = (state: Loaded) => {
    if (stopped) return
    applyGridState(table, resolveState({ url: state, defaults }), host)
    last = current()
  }

  const saveAll = saver(key, stores, warn)
  const save = async () => {
    timer = undefined
    const state = current()
    if (stopped || sameJson(state, last)) return
    last = state
    await saveAll(state)
  }

  const schedule = () => {
    if (stopped) return
    clearTimeout(timer)
    timer = setTimeout(() => void save(), wait)
  }

  const loaded = loadFirst(key, stores, warn)
  let ready: Promise<void>
  if (is.promise(loaded)) {
    const before = current()
    ready = loaded.then(state => {
      // A change by the user while the store loaded wins over the stored state.
      if (state && sameJson(current(), before)) apply(state)
    })
  } else {
    if (loaded) apply(loaded)
    ready = Promise.resolve()
  }

  const subscriptions = [
    table.store.subscribe(schedule).unsubscribe,
    host?.subscribe?.(schedule),
    // A store also tells about its own save (the router fires `routeDidChange` later). That
    // echo is skipped, so it cannot undo a change that the user made after the save.
    ...stores.map(store =>
      store.subscribe?.(key, state => {
        if (!sameJson(withoutDefaults(resolveState({ url: state, defaults }), defaults), last)) {
          apply(state)
        }
      }),
    ),
  ]

  return {
    ready,
    flush() {
      clearTimeout(timer)
      return save()
    },
    stop() {
      stopped = true
      clearTimeout(timer)
      for (const unsubscribe of subscriptions) unsubscribe?.()
    },
  }
}
