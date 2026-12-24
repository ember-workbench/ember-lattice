import is from '@sindresorhus/is'
import { canonical, consoleWarn } from './internal.ts'
import { migrate } from './migrate.ts'
import type { GridState } from './grid-state.ts'

/** One place that keeps grid state. `load` can be sync (URL, localStorage) or async (server). */
export interface StateStore {
  load(key: string): GridState | undefined | Promise<GridState | undefined>
  save(key: string, state: GridState): void | Promise<void>
  /** Calls `listener` when the state changes outside the grid (the back button, for example). */
  subscribe?(key: string, listener: (state: GridState | undefined) => void): () => void
}

interface WarnOption {
  /** Gets each dev warning. The default is `console.warn`. */
  warn?: (message: string) => void
}

// One-letter names for the top-level keys in the URL. Never change a name: old links use it.
const SHORT: Record<string, string> = {
  columnOrder: 'o',
  columnPinning: 'p',
  columnSizing: 'w',
  columnVisibility: 'h',
  sorting: 's',
  columnFilters: 'f',
  globalFilter: 'q',
  grouping: 'g',
  expanded: 'e',
  rowSelection: 'r',
  pagination: 'n',
  scroll: 'y',
  activeCell: 'a',
}
const LONG = Object.fromEntries(Object.entries(SHORT).map(([long, short]) => [short, long]))
const rename = (state: object, names: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(state).map(([key, value]) => [
      Object.hasOwn(names, key) ? names[key]! : key,
      value,
    ]),
  )

/**
 * A short and stable string for `state`: JSON with one-letter top-level keys and sorted keys,
 * as base64url with no padding.
 */
export function encodeState(state: GridState): string {
  const bytes = new TextEncoder().encode(JSON.stringify(canonical(rename(state, SHORT))))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The state in `text`, or `undefined` when the text is not a valid state. It never throws. */
export function decodeState(text: string, options: WarnOption = {}): GridState | undefined {
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const parsed: unknown = JSON.parse(json)
    return migrate(is.plainObject(parsed) ? rename(parsed, LONG) : parsed, options)
  } catch {
    return undefined
  }
}

/** True when `state` has no key other than the version. */
export const isEmptyState = (state: GridState) => Object.keys(state).every(key => key === 'v')

/** The part of the Ember router service that `urlStore` uses. */
export interface RouterLike {
  currentRoute?: { queryParams: Record<string, unknown> } | null
  replaceWith(options: { queryParams: Record<string, string | null> }): unknown
  on?(event: 'routeDidChange', listener: () => void): unknown
  off?(event: 'routeDidChange', listener: () => void): unknown
}

/** The part of `window` that `urlStore` uses when there is no router. */
export interface WindowLike {
  location: { href: string }
  history: { state: unknown; replaceState(state: unknown, unused: string, url: string): void }
  addEventListener(type: 'popstate', listener: () => void): void
  removeEventListener(type: 'popstate', listener: () => void): void
}

export interface UrlStoreOptions extends WarnOption {
  /**
   * The Ember router service. The route must declare the query param (the `key`), because
   * Ember drops a query param that no controller declares.
   */
  router?: RouterLike
  /** The window to use when there is no router. The default is the global `window`. */
  window?: WindowLike
}

/**
 * Keeps the state in one query param, named by the store key. The param holds the encoded
 * state (see `encodeState`); a state with no key removes the param.
 */
export function urlStore(options: UrlStoreOptions = {}): StateStore {
  const { router, warn = consoleWarn } = options
  const win = () => options.window ?? (globalThis as unknown as { window: WindowLike }).window
  const read = (key: string): string | undefined => {
    const value = router
      ? router.currentRoute?.queryParams[key]
      : new URL(win().location.href).searchParams.get(key)
    return is.string(value) && value !== '' ? value : undefined
  }
  // The last text that each subscriber knows.
  const known = new Set<{ key: string; text: string | undefined }>()
  const load = (key: string) => {
    const text = read(key)
    return text === undefined ? undefined : decodeState(text, { warn })
  }
  const writeUrl = (key: string, text: string | null) => {
    const url = new URL(win().location.href)
    if (text === null) url.searchParams.delete(key)
    else url.searchParams.set(key, text)
    win().history.replaceState(win().history.state, '', url.href)
    // `replaceState` fires no event. Without this, Back to the text of before the save tells nothing.
    for (const entry of known) if (entry.key === key) entry.text = read(key)
  }
  return {
    load,
    save(key, state) {
      const text = isEmptyState(state) ? null : encodeState(state)
      if ((read(key) ?? null) === text) return
      if (router) router.replaceWith({ queryParams: { [key]: text } })
      else writeUrl(key, text)
    },
    subscribe(key, listener) {
      const entry = { key, text: read(key) }
      known.add(entry)
      const changed = () => {
        const text = read(key)
        if (text === entry.text) return
        entry.text = text
        listener(load(key))
      }
      if (router) {
        router.on?.('routeDidChange', changed)
        return () => {
          known.delete(entry)
          router.off?.('routeDidChange', changed)
        }
      }
      win().addEventListener('popstate', changed)
      return () => {
        known.delete(entry)
        win().removeEventListener('popstate', changed)
      }
    },
  }
}

/** The part of `Storage` that `localStore` uses. */
export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export interface LocalStoreOptions extends WarnOption {
  /** The default is `globalThis.localStorage`. A function is called on each use. */
  storage?: StorageLike | (() => StorageLike)
  /** The prefix of each storage key. The default is `lattice:`. */
  prefix?: string
}

/**
 * Keeps the state in localStorage. It never throws: when storage is not there (private mode),
 * is full (quota) or holds bad JSON, `load` gives `undefined` and `save` does nothing.
 */
export function localStore(options: LocalStoreOptions = {}): StateStore {
  const { prefix = 'lattice:', warn = consoleWarn } = options
  // Even a read of `localStorage` can throw (a sandboxed frame), so it is inside the try.
  const storage = (): StorageLike =>
    is.function(options.storage) ? options.storage() : (options.storage ?? globalThis.localStorage)
  return {
    load(key) {
      try {
        const text = storage().getItem(prefix + key)
        return text === null ? undefined : migrate(JSON.parse(text), { warn })
      } catch {
        return undefined
      }
    },
    save(key, state) {
      try {
        if (isEmptyState(state)) storage().removeItem(prefix + key)
        else storage().setItem(prefix + key, JSON.stringify(state))
      } catch (error) {
        warn(`Lattice state: localStorage did not save "${key}". ${String(error)}`)
      }
    },
  }
}

export type ViewScope = 'personal' | 'shared'

/** A saved view. A shared view is for everyone; a locked view changes only by an explicit call. */
export interface SavedView {
  id: string
  /** The grid that the view is for: the store key. */
  key: string
  name: string
  scope: ViewScope
  locked?: boolean
  state: GridState
}

/** The async views API of a data source. The server decides who can see a personal view. */
export interface ViewSource {
  listViews(): Promise<SavedView[]>
  saveView(view: Omit<SavedView, 'id'> & { id?: string }): Promise<SavedView>
  deleteView(id: string): Promise<void>
}

export interface ViewInput {
  name: string
  scope: ViewScope
  locked?: boolean
  state: GridState
}

export interface ServerStore extends StateStore {
  load(key: string): Promise<GridState | undefined>
  save(key: string, state: GridState): Promise<void>
  /** The personal and the shared view with the current view name. */
  loadLayers(key: string): Promise<{ personal?: GridState; shared?: GridState }>
  listViews(key: string): Promise<SavedView[]>
  /** Saves a view. A `shared` scope is "save for everyone": only this call writes one. */
  saveView(key: string, view: ViewInput): Promise<SavedView>
  deleteView(id: string): Promise<void>
}

export interface ServerStoreOptions extends WarnOption {
  /** The name of the view that the grid shows and that `save` writes. The default is `Default`. */
  view?: string
}

/**
 * Saved views through a data source. `save` (the automatic save) writes only the personal
 * view, and never over a locked view. `load` gives the personal view, then the shared view.
 */
export function serverStore(source: ViewSource, options: ServerStoreOptions = {}): ServerStore {
  const { view: name = 'Default', warn = consoleWarn } = options
  const listViews = async (key: string) =>
    (await source.listViews())
      .filter(view => view.key === key)
      .map(view => ({ ...view, state: migrate(view.state, { warn }) ?? { v: view.state.v } }))
  const find = (views: SavedView[], viewName: string, scope: ViewScope) =>
    views.find(view => view.name === viewName && view.scope === scope)

  const store: ServerStore = {
    listViews,
    deleteView: id => source.deleteView(id),
    async loadLayers(key) {
      const views = await listViews(key)
      return {
        personal: find(views, name, 'personal')?.state,
        shared: find(views, name, 'shared')?.state,
      }
    },
    async load(key) {
      const { personal, shared } = await store.loadLayers(key)
      return personal ?? shared
    },
    async saveView(key, input) {
      const old = find(
        await source.listViews().then(all => all.filter(v => v.key === key)),
        input.name,
        input.scope,
      )
      if (old?.locked && input.locked === undefined) {
        throw new Error(`Lattice state: the view "${input.name}" is locked.`)
      }
      return source.saveView({ locked: old?.locked, ...input, id: old?.id, key })
    },
    async save(key, state) {
      try {
        await store.saveView(key, { name, scope: 'personal', state })
      } catch (error) {
        warn(`Lattice state: the personal view did not save. ${String(error)}`)
      }
    },
  }
  return store
}
