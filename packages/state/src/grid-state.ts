import is from '@sindresorhus/is'
import type {
  ColumnFiltersState,
  ColumnPinningState,
  ColumnSizingState,
  ColumnVisibilityState,
  ExpandedState,
  GroupingState,
  PaginationState,
  RowSelectionState,
  SortingState,
} from '@ember-lattice/core'

/** The schema version of a `GridState`. Add a migration when you change the shape. */
export const SCHEMA_VERSION = 1

export interface ScrollOffset {
  top: number
  left: number
}

export interface CellRef {
  rowId: string
  columnId: string
}

/** The state keys that the Grid owns, not the table. */
export interface HostState {
  scroll?: ScrollOffset
  activeCell?: CellRef | null
}

/**
 * The Grid implements this to persist its own keys (scroll offset and active cell).
 * `subscribe` is optional: without it, a change to these keys saves with the next table change.
 */
export interface GridStateHost {
  read(): HostState
  apply(state: HostState): void
  subscribe?(listener: () => void): () => void
}

/** The persistable grid state as JSON. Each key is optional: a missing key keeps its default. */
export interface GridState extends HostState {
  v: number
  columnOrder?: string[]
  columnPinning?: ColumnPinningState
  columnSizing?: ColumnSizingState
  columnVisibility?: ColumnVisibilityState
  sorting?: SortingState
  columnFilters?: ColumnFiltersState
  globalFilter?: unknown
  grouping?: GroupingState
  expanded?: ExpandedState
  rowSelection?: RowSelectionState
  pagination?: PaginationState
}

/** The table slices in a `GridState`. The table has a slice only when its feature is registered. */
export const TABLE_KEYS = [
  'columnOrder',
  'columnPinning',
  'columnSizing',
  'columnVisibility',
  'sorting',
  'columnFilters',
  'globalFilter',
  'grouping',
  'expanded',
  'rowSelection',
  'pagination',
] as const

export const HOST_KEYS = ['scroll', 'activeCell'] as const

/**
 * The part of a Lattice table that this package uses. Any table from `constructTable` has it.
 * The feature setters (`setSorting` and the others) are found by name at run time.
 */
export interface TableLike {
  readonly store: {
    readonly state: object
    subscribe(listener: () => void): { unsubscribe: () => void }
  }
  readonly atoms: object
}

// `columnOrder` → `setColumnOrder`: each feature setter goes through the slice owner.
const setterOf = (key: string) => `set${key[0]!.toUpperCase()}${key.slice(1)}`

/** Reads the persistable state of `table` (and of `host`, when given) as JSON. */
export function gridState(table: TableLike, host?: GridStateHost): GridState {
  const slices = table.store.state as Record<string, unknown>
  const state: Record<string, unknown> = { v: SCHEMA_VERSION }
  for (const key of TABLE_KEYS) {
    if (key in table.atoms && slices[key] !== undefined) state[key] = slices[key]
  }
  return { ...(state as unknown as GridState), ...host?.read() }
}

/** The keys of `state` that the Grid owns. */
function hostState(state: GridState): HostState {
  const own: HostState = {}
  for (const key of HOST_KEYS) if (key in state) Object.assign(own, { [key]: state[key] })
  return own
}

/** Sets each key of `state` on `table` (and on `host`). A key the table has no feature for stays unused. */
export function applyGridState(table: TableLike, state: GridState, host?: GridStateHost): void {
  const api = table as unknown as Record<string, unknown>
  for (const key of TABLE_KEYS) {
    if (!(key in state) || !(key in table.atoms)) continue
    const set = api[setterOf(key)]
    if (is.function(set)) set.call(table, state[key])
  }
  const own = hostState(state)
  if (host && Object.keys(own).length > 0) host.apply(own)
}
