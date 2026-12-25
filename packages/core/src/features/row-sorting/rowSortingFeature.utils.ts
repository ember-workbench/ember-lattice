// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/row-sorting/rowSortingFeature.utils.ts @ 9.3.1.
import { isDevelopingApp } from '@embroider/macros'
import { cloneState, isFunction, setStateSlice } from '../../utils.ts'
import { reSplitAlphaNumeric, sortFn_basic } from './sortFns.ts'
import type { CellData, RowData, Updater } from '../../types/type-utils.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { Column_Internal } from '../../types/Column.ts'
import type { Row } from '../../types/Row.ts'
import type { SortDirection, SortFn, SortingState } from './rowSortingFeature.types.ts'

// State Utils

/**
 * Creates the default sorting state.
 *
 * The feature default is an empty array, meaning no columns are sorted. Reset
 * APIs use this value when `defaultState` is `true`.
 *
 * @example
 * ```ts
 * const sorting = getDefaultSortingState()
 * ```
 */
export function getDefaultSortingState(): SortingState {
  return []
}

/**
 * Routes a sorting updater through the table's sorting change handler.
 *
 * The updater may be a next `SortingState` array or a function of the previous
 * sorting state, matching the instance `table.setSorting` behavior. State
 * owners receive an equality-guarded updater so structurally equal sorting
 * values preserve the owner's existing reference.
 *
 * @example
 * ```ts
 * table_setSorting(table, (old) => [...old, { id: 'age', desc: true }])
 * ```
 */
export function table_setSorting<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  updater: Updater<SortingState>,
) {
  setStateSlice(table, 'sorting', updater)
}

/**
 * Resets `sorting` to the configured initial state or feature default.
 *
 * With no argument, the reset clones `table.initialState.sorting` when it
 * exists. Passing `true` ignores initial state and resets to `[]`.
 *
 * @example
 * ```ts
 * table_resetSorting(table)
 * table_resetSorting(table, true)
 * ```
 */
export function table_resetSorting<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  defaultState?: boolean,
) {
  table_setSorting(table, defaultState ? [] : cloneState(table.initialState.sorting ?? []))
}

/**
 * Resets sorting after the table data changes when explicitly enabled.
 *
 * Unlike other auto-reset behaviors, sorting is preserved by default. An
 * explicit `autoResetAll` value takes precedence over `autoResetSorting`.
 *
 * @example
 * ```ts
 * table_autoResetSorting(table)
 * ```
 */
export function table_autoResetSorting<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
) {
  // The core row model is available without the sorting feature. Avoid
  // routing an update when this table has no sorting state to reset.
  if (!table.atoms.sorting) return

  if (table.options.autoResetAll ?? table.options.autoResetSorting ?? false) {
    table_resetSorting(table)
  }
}

// Column Utils

/**
 * Chooses a built-in sorting function from sampled filtered row values.
 *
 * Date-like values use `datetime`, mixed text/numeric strings use
 * `alphanumeric`, plain strings use `text`, and unknown values fall back to
 * `basic`.
 *
 * @example
 * ```ts
 * const sortFn = column_getAutoSortFn(column)
 * ```
 */
export function column_getAutoSortFn<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>): SortFn<TFeatures, TData> {
  const firstRows = column.table.getFilteredRowModel().flatRows.slice(0, 10)
  const sortFnName = getAutoSortFnName(firstRows, column.id)

  return (sortFnName && getRegisteredAutoSortFn(column, sortFnName)) || sortFn_basic
}

/** The first date or mixed text decides. Rows with only plain text use `text`. */
function getAutoSortFnName<TFeatures extends TableFeatures, TData extends RowData>(
  rows: Array<Row<TFeatures, TData>>,
  columnId: string,
): 'alphanumeric' | 'datetime' | 'text' | undefined {
  let isString = false

  for (let i = 0; i < rows.length; i++) {
    const value = rows[i]!.getValue(columnId)

    if (Object.prototype.toString.call(value) === '[object Date]') {
      return 'datetime'
    }

    if (typeof value === 'string') {
      isString = true

      if (value.split(reSplitAlphaNumeric).length > 1) {
        return 'alphanumeric'
      }
    }
  }

  return isString ? 'text' : undefined
}

function getRegisteredAutoSortFn<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
  sortFnName: string,
): SortFn<TFeatures, TData> | undefined {
  const sortFns: Record<string, SortFn<TFeatures, TData>> | undefined =
    column.table._rowModelFns.sortFns
  const sortFn = sortFns?.[sortFnName]
  if (sortFn) return sortFn

  if (isDevelopingApp()) {
    console.warn(`sortFn '${sortFnName}' (auto) for column '${column.id}' is not registered`)
  }

  // String columns degrade to a registered text sort before basic
  return sortFnName === 'alphanumeric' ? sortFns?.text : undefined
}

/**
 * Chooses the default first sort direction from sampled filtered row values.
 *
 * The first non-nullish value among the sampled rows decides: string columns
 * start ascending so alphabetical order is natural; other value types (or
 * columns with no non-nullish sample) start descending. Sampling past leading
 * nullish values keeps the toggle cycle stable when sorting or a data swap
 * moves an empty value into the first row.
 *
 * @example
 * ```ts
 * const direction = column_getAutoSortDir(column)
 * ```
 */
export function column_getAutoSortDir<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>) {
  const firstRows = column.table.getFilteredRowModel().flatRows.slice(0, 10)

  for (let i = 0; i < firstRows.length; i++) {
    const value = firstRows[i]!.getValue(column.id)

    if (value == null) {
      continue
    }

    return typeof value === 'string' ? 'asc' : 'desc'
  }

  return 'desc'
}

/**
 * Resolves the sorting function configured for a column.
 *
 * Function-valued `columnDef.sortFn` is returned directly, `'auto'` delegates
 * to `column_getAutoSortFn`, and string values are looked up in the table's
 * sorting function registry before falling back to `basic`.
 *
 * @example
 * ```ts
 * const sortFn = column_getSortFn(column)
 * ```
 */
export function column_getSortFn<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>): SortFn<TFeatures, TData> {
  const sortFns: Record<string, SortFn<TFeatures, TData>> | undefined =
    column.table._rowModelFns.sortFns

  if (isFunction(column.columnDef.sortFn)) {
    return column.columnDef.sortFn
  }

  if (column.columnDef.sortFn === 'auto') {
    return column_getAutoSortFn(column)
  }

  const sortFn = sortFns?.[column.columnDef.sortFn as string]

  if (isDevelopingApp() && !sortFn) {
    console.warn(
      `sortFn '${String(column.columnDef.sortFn)}' for column '${column.id}' is not registered`,
    )
  }

  return sortFn ?? sortFn_basic
}

/**
 * Applies the next sorting state for this column.
 *
 * The toggle can add, replace, flip, or remove this column's sort entry. Multi
 * sorting respects `enableMultiSort`, `enableMultiRemove`,
 * `maxMultiSortColCount`, and the `multi` argument.
 *
 * @example
 * ```ts
 * column_toggleSorting(column, undefined, true)
 * ```
 */
export function column_toggleSorting<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>, desc?: boolean, multi?: boolean) {
  // this needs to be outside of table.setSorting to be in sync with rerender
  const nextSortingOrder = column_getNextSortingOrder(
    column,
    multi && column_getCanMultiSort(column),
  )
  const hasManualValue = typeof desc !== 'undefined'

  table_setSorting(column.table, old => {
    const isSorted = old.some(d => d.id === column.id)
    const nextDesc = hasManualValue ? desc : nextSortingOrder === 'desc'
    const nextSort = { id: column.id, desc: nextDesc }
    const isMultiMode = !!(old.length && column_getCanMultiSort(column) && multi)

    if (!isSorted) {
      return isMultiMode ? addSort(column, old, nextSort) : [nextSort]
    }

    // A toggle at the end of the cycle removes the sorting. A manual value does not.
    if (!hasManualValue && !nextSortingOrder) {
      return isMultiMode ? old.filter(d => d.id !== column.id) : []
    }

    return isMultiMode
      ? old.map(d => (d.id === column.id ? { ...d, desc: nextDesc } : d))
      : [nextSort]
  })
}

/** Adds a sort at the end, and keeps the latest `maxMultiSortColCount` columns. */
function addSort<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
  old: SortingState,
  nextSort: SortingState[number],
): SortingState {
  const newSorting = [...old, nextSort]
  newSorting.splice(
    0,
    newSorting.length - (column.table.options.maxMultiSortColCount ?? Number.MAX_SAFE_INTEGER),
  )
  return newSorting
}

/**
 * Resolves the first direction used when this column begins sorting.
 *
 * Column-level `sortDescFirst` wins, then table-level `sortDescFirst`, then the
 * auto direction inferred from sampled values.
 *
 * @example
 * ```ts
 * const firstDirection = column_getFirstSortDir(column)
 * ```
 */
export function column_getFirstSortDir<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>) {
  const sortDescFirst =
    column.columnDef.sortDescFirst ??
    column.table.options.sortDescFirst ??
    column_getAutoSortDir(column) === 'desc'
  return sortDescFirst ? 'desc' : 'asc'
}

/**
 * Resolves the next sort order for this column's toggle cycle.
 *
 * The cycle starts with the first sort direction, flips between `asc` and
 * `desc`, and can return `false` when sorting removal is enabled.
 *
 * @example
 * ```ts
 * const nextOrder = column_getNextSortingOrder(column)
 * ```
 */
export function column_getNextSortingOrder<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>, multi?: boolean) {
  const firstSortDirection = column_getFirstSortDir(column)
  const isSorted = column_getIsSorted(column)

  if (!isSorted) {
    return firstSortDirection
  }

  if (isSorted !== firstSortDirection && canRemoveSorting(column, multi)) {
    return false
  }
  return isSorted === 'desc' ? 'asc' : 'desc'
}

function canRemoveSorting<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>, multi: boolean | undefined) {
  const options = column.table.options
  if (!(options.enableSortingRemoval ?? true)) return false
  // A multi-sort toggle also needs `enableMultiRemove`
  return multi ? (options.enableMultiRemove ?? true) : true
}

/**
 * Checks whether this accessor column can participate in sorting.
 *
 * The column must have an accessor and sorting must be enabled by both the
 * column definition and table options.
 *
 * @example
 * ```ts
 * const canSort = column_getCanSort(column)
 * ```
 */
export function column_getCanSort<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>) {
  return (
    (column.columnDef.enableSorting ?? true) &&
    (column.table.options.enableSorting ?? true) &&
    !!column.accessorFn
  )
}

/**
 * Checks whether this column can be added to a multi-sort state.
 *
 * Column-level `enableMultiSort` wins over table-level `enableMultiSort`; if
 * neither is set, accessor columns can multi-sort by default.
 *
 * @example
 * ```ts
 * const canMultiSort = column_getCanMultiSort(column)
 * ```
 */
export function column_getCanMultiSort<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>): boolean {
  return (
    column.columnDef.enableMultiSort ?? column.table.options.enableMultiSort ?? !!column.accessorFn
  )
}

/**
 * Reads this column's current sort direction.
 *
 * The result is `false` when the column is not sorted, otherwise `'asc'` or
 * `'desc'` based on the column's entry in `state.sorting`.
 *
 * @example
 * ```ts
 * const direction = column_getIsSorted(column)
 * ```
 */
export function column_getIsSorted<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>): false | SortDirection {
  const columnSort = column.table.atoms.sorting?.get()?.find(d => d.id === column.id)
  return !columnSort ? false : columnSort.desc ? 'desc' : 'asc'
}

/**
 * Finds this column's position in the ordered `state.sorting` array.
 *
 * The result is `-1` when the column is not sorted.
 *
 * @example
 * ```ts
 * const index = column_getSortIndex(column)
 * ```
 */
export function column_getSortIndex<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>): number {
  return column.table.atoms.sorting?.get()?.findIndex(d => d.id === column.id) ?? -1
}

/**
 * Removes this column from the sorting state.
 *
 * Other sorted columns are preserved, including their relative order.
 *
 * @example
 * ```ts
 * column_clearSorting(column)
 * ```
 */
export function column_clearSorting<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>) {
  // clear sorting for just 1 column
  table_setSorting(column.table, old => (old.length ? old.filter(d => d.id !== column.id) : []))
}

/**
 * Creates a header event handler that toggles this column's sorting.
 *
 * The handler ignores events when the column cannot sort, and asks
 * `options.isMultiSortEvent` whether the event should add to a multi-sort.
 *
 * @example
 * ```ts
 * const onClick = column_getToggleSortingHandler(column)
 * ```
 */
export function column_getToggleSortingHandler<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>) {
  const canSort = column_getCanSort(column)

  return (e: unknown) => {
    if (!canSort) return
    column_toggleSorting(
      column,

      undefined,
      column_getCanMultiSort(column) ? column.table.options.isMultiSortEvent?.(e) : false,
    )
  }
}
