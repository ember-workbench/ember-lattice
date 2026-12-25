// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/row-aggregation/rowAggregationFeature.utils.ts @ 9.3.1.
import { isDevelopingApp } from '@embroider/macros'
import { hasOwn, makeObjectMap } from '../../utils.ts'
import { valuesAggregationFn } from '../column-pivoting/valuesAggregation.ts'
import type { Cell } from '../../types/Cell.ts'
import type { Column, Column_Internal } from '../../types/Column.ts'
import type { Row } from '../../types/Row.ts'
import type { Table } from '../../types/Table.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { CellData, RowData } from '../../types/type-utils.ts'
import type {
  AggregationContext,
  AggregationFnDef,
  AggregationFnRef,
  AggregationValueContext,
  AggregationValueOptions,
  AggregationValueResult,
  ColumnAggregationValue,
  ResolvedAggregationFn,
} from './rowAggregationFeature.types.ts'

interface AggregationCacheEntry {
  aggregationFnOption: unknown
  dependency: unknown
  maxDepth: number
  registry: unknown
  value: unknown
}

/** Per-column instance caches of this feature. They are not state. */
interface AggregationColumnCaches {
  _aggregationValueCache?: AggregationCacheEntry
  _resolvedAggregationFnsCache?: unknown
}

/** The grouping column of a synthetic grouped row (column grouping instance data). */
function groupingColumnIdOf(row: object): string | undefined {
  return (row as { groupingColumnId?: string }).groupingColumnId
}

interface ResolvedAggregationFnsCacheEntry<TFeatures extends TableFeatures, TData extends RowData> {
  coreRowModel: unknown
  option: unknown
  registry: unknown
  value: ReadonlyArray<ResolvedAggregationFn<TFeatures, TData>>
}

// The predicate names the definition type. `Extract<T, { aggregate: unknown }>` does not
// resolve when an augmented `AggregationFns` makes the key union a deferred conditional type.
function isAggregationFnDef<TFeatures extends TableFeatures, TData extends RowData>(
  value: AggregationFnRef<TFeatures, TData, unknown, unknown>,
): value is AggregationFnDef<TFeatures, TData, unknown, unknown> {
  return !!value && typeof value === 'object' && 'aggregate' in value
}

function isAggregationFnDescriptor<T>(
  value: T,
): value is Extract<T, { aggregationFn: unknown; id: string }> {
  return !!value && typeof value === 'object' && 'id' in value && 'aggregationFn' in value
}

function resolveMaxAggregationDepth(maxDepth: number | undefined) {
  return maxDepth === undefined || Number.isNaN(maxDepth) ? 0 : Math.max(0, Math.floor(maxDepth))
}

function collectNormalizedAggregationRow<TFeatures extends TableFeatures, TData extends RowData>(
  row: Row<TFeatures, TData>,
  depth: number,
  maxDepth: number,
  collected: Map<string, Row<TFeatures, TData>>,
): void {
  if (row.subRows.length && depth < maxDepth) {
    for (let i = 0; i < row.subRows.length; i++) {
      collectNormalizedAggregationRow(row.subRows[i]!, depth + 1, maxDepth, collected)
    }
    return
  }

  if (!collected.has(row.id)) {
    collected.set(row.id, row)
  }
}

function collectUniqueAggregationRow<TFeatures extends TableFeatures, TData extends RowData>(
  row: Row<TFeatures, TData>,
  depth: number,
  maxDepth: number,
  result: Array<Row<TFeatures, TData>>,
): void {
  if (row.subRows.length && depth < maxDepth) {
    for (let i = 0; i < row.subRows.length; i++) {
      collectUniqueAggregationRow(row.subRows[i]!, depth + 1, maxDepth, result)
    }
    return
  }

  result.push(row)
}

/**
 * Selects unique rows at a maximum relative depth in encounter order.
 * Branches that end before the requested depth contribute their deepest row.
 */
export function normalizeAggregationRows<TFeatures extends TableFeatures, TData extends RowData>(
  rows: ReadonlyArray<Row<TFeatures, TData>>,
  maxDepth = 0,
): Array<Row<TFeatures, TData>> {
  // A Map keeps the encounter order
  const collected = new Map<string, Row<TFeatures, TData>>()
  const normalizedMaxDepth = resolveMaxAggregationDepth(maxDepth)

  for (let i = 0; i < rows.length; i++) {
    collectNormalizedAggregationRow(rows[i]!, 0, normalizedMaxDepth, collected)
  }

  return Array.from(collected.values())
}

/**
 * Frontier selection for rows that are distinct nodes of a single row tree —
 * the row models the table builds itself. Skips `normalizeAggregationRows`'
 * duplicate-id guard (disjoint subtrees cannot revisit a row) and returns
 * `rows` unchanged when no row descends, so the default `maxDepth: 0` case
 * costs nothing per aggregation.
 */
export function normalizeUniqueAggregationRows<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(rows: ReadonlyArray<Row<TFeatures, TData>>, maxDepth = 0): ReadonlyArray<Row<TFeatures, TData>> {
  const normalizedMaxDepth = resolveMaxAggregationDepth(maxDepth)

  const needsDescent = normalizedMaxDepth > 0 && rows.some(row => row.subRows.length > 0)
  if (!needsDescent) return rows

  const result: Array<Row<TFeatures, TData>> = []

  for (let i = 0; i < rows.length; i++) {
    collectUniqueAggregationRow(rows[i]!, 0, normalizedMaxDepth, result)
  }

  return result
}

function getAutoAggregationFnName(value: unknown): 'extent' | 'sum' | undefined {
  if (typeof value === 'number') {
    return 'sum'
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return 'extent'
  }

  return undefined
}

/** Resolves the `sum` or `extent` definition inferred from the first core row. */
export function column_getAutoAggregationFn<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(column: Column_Internal<TFeatures, TData, TValue>) {
  const value = column.table.getCoreRowModel().flatRows[0]?.getValue(column.id)

  const name = getAutoAggregationFnName(value)
  if (!name) return undefined

  const aggregationFn = column.table._rowModelFns.aggregationFns?.[name]

  if (isDevelopingApp() && !aggregationFn) {
    console.warn(`aggregationFn '${name}' (auto) for column '${column.id}' is not registered`)
  }

  return aggregationFn
}

/** Lattice: the Values zone aggregate (`columnPivoting.values`) wins over the column def. */
function aggregationOption<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(column: Column_Internal<TFeatures, TData, TValue>) {
  return valuesAggregationFn(column) ?? column.columnDef.aggregationFn
}

function resolveAggregationFn<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
  ref: AggregationFnRef<TFeatures, TData, unknown, unknown>,
): AggregationFnDef<TFeatures, TData, unknown, unknown> | undefined {
  if (isAggregationFnDef(ref)) return ref
  if (ref === 'auto') return column_getAutoAggregationFn(column)

  const aggregationFn = column.table._rowModelFns.aggregationFns?.[ref as string]
  if (isDevelopingApp() && !aggregationFn) {
    console.warn(`aggregationFn '${String(ref)}' for column '${column.id}' is not registered`)
  }
  return aggregationFn
}

/** Resolves and validates a column's scalar or multiple aggregation option. */
export function column_getAggregationFns<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
): ReadonlyArray<ResolvedAggregationFn<TFeatures, TData>> {
  const option = aggregationOption(column)
  const registry = column.table._rowModelFns.aggregationFns
  const coreRowModel = column.table.getCoreRowModel()
  const previous = (column as typeof column & AggregationColumnCaches)
    ._resolvedAggregationFnsCache as ResolvedAggregationFnsCacheEntry<TFeatures, TData> | undefined

  if (
    previous &&
    previous.option === option &&
    previous.registry === registry &&
    previous.coreRowModel === coreRowModel
  ) {
    return previous.value
  }

  const value = resolveAggregationOption(column, option)
  ;(column as typeof column & AggregationColumnCaches)._resolvedAggregationFnsCache = {
    coreRowModel,
    option,
    registry,
    value,
  } satisfies ResolvedAggregationFnsCacheEntry<TFeatures, TData>
  return value
}

function resolveAggregationOption<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
  option: unknown,
): ReadonlyArray<ResolvedAggregationFn<TFeatures, TData>> {
  if (option == null) return []
  if (Array.isArray(option)) return resolveAggregationItems(column, option)

  return [
    {
      aggregationFn: resolveAggregationFn(
        column,
        option as AggregationFnRef<TFeatures, TData, unknown, unknown>,
      ),
      id: typeof option === 'string' ? option : undefined,
    },
  ]
}

type AggregationItem<TFeatures extends TableFeatures, TData extends RowData> =
  | AggregationFnRef<TFeatures, TData, unknown, unknown>
  | { aggregationFn: AggregationFnRef<TFeatures, TData, unknown, unknown>; id: string }

function aggregationItemId(item: unknown): string | undefined {
  if (typeof item === 'string') return item
  return isAggregationFnDescriptor(item) ? (item as { id: string }).id : undefined
}

/** Resolves a list of functions. An item with no id, or with the id of another, has no function. */
function resolveAggregationItems<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
  items: ReadonlyArray<AggregationItem<TFeatures, TData>>,
): Array<ResolvedAggregationFn<TFeatures, TData>> {
  const ids = makeObjectMap<number>()
  for (let i = 0; i < items.length; i++) {
    const id = aggregationItemId(items[i])
    if (id !== undefined) ids[id] = (ids[id] ?? 0) + 1
  }

  const resolved: Array<ResolvedAggregationFn<TFeatures, TData>> = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!
    const id = aggregationItemId(item)
    const problem = aggregationIdProblem(ids, id)

    if (problem) {
      if (isDevelopingApp()) {
        const name = id === undefined ? `at index ${i}` : `id '${id}'`
        console.warn(`aggregationFn ${name} for column '${column.id}' ${problem}`)
      }
      resolved.push({ aggregationFn: undefined, id })
      continue
    }

    const ref = isAggregationFnDescriptor(item) ? item.aggregationFn : item
    resolved.push({
      aggregationFn: resolveAggregationFn(
        column,
        ref as AggregationFnRef<TFeatures, TData, unknown, unknown>,
      ),
      id,
    })
  }

  return resolved
}

function aggregationIdProblem(ids: Record<string, number>, id: string | undefined) {
  if (id === undefined) return 'needs a stable id'
  return ids[id]! > 1 ? 'is duplicated' : undefined
}

function getSubRowResult(subRowValue: unknown, isMultiple: boolean, id: string | undefined) {
  if (!isMultiple) return subRowValue
  if (!id || !subRowValue || typeof subRowValue !== 'object') return undefined
  return hasOwn(subRowValue, id) ? (subRowValue as Record<string, unknown>)[id] : undefined
}

/** Tells if each sub-row is a group of another column, thus has a result for this column. */
function canMergeSubRows(subRows: ReadonlyArray<object> | undefined, columnId: string) {
  return (
    !!subRows?.length &&
    subRows.every(row => !!groupingColumnIdOf(row) && groupingColumnIdOf(row) !== columnId)
  )
}

/** Executes every configured aggregation over a depth-selected row frontier. */
export function aggregateColumnValue<TFeatures extends TableFeatures, TData extends RowData>(args: {
  maxDepth?: number
  subRows?: ReadonlyArray<Row<TFeatures, TData>>
  column: Column<TFeatures, TData, unknown>
  groupingRow?: Row<TFeatures, TData>
  rows: ReadonlyArray<Row<TFeatures, TData>>
  /**
   * Marks `rows` as distinct nodes of a single row tree (rows the table's own
   * row models produced), enabling frontier selection without the
   * duplicate-id guard. Caller-supplied row arrays must omit this.
   */
  uniqueRows?: boolean
}): unknown {
  const { subRows, column, groupingRow, rows, uniqueRows } = args
  const internalColumn = column as Column_Internal<TFeatures, TData, unknown>
  const maxDepth = resolveMaxAggregationDepth(
    args.maxDepth ?? internalColumn.columnDef.maxAggregationDepth,
  )
  const aggregationRows = uniqueRows
    ? normalizeUniqueAggregationRows(rows, maxDepth)
    : normalizeAggregationRows(rows, maxDepth)
  const entries = column_getAggregationFns(internalColumn)
  const isMultiple = Array.isArray(aggregationOption(internalColumn))
  const canMerge = canMergeSubRows(subRows, column.id)

  const getValue = (row: Row<TFeatures, TData>) => row.getValue(column.id)

  const execute = (entry: ResolvedAggregationFn<TFeatures, TData>) => {
    const definition = entry.aggregationFn
    if (!definition) return undefined

    const context: AggregationContext<TFeatures, TData, unknown> = {
      ...(subRows ? { subRows } : {}),
      column,
      columnId: column.id,
      getValue,
      ...(groupingRow ? { groupingRow } : {}),
      maxDepth,
      rows: aggregationRows,
      table: column.table as unknown as Table<TFeatures, TData>,
    }

    if (canMerge && subRows && definition.merge) {
      return definition.merge({
        ...context,
        subRowResults: subRows.map(row =>
          getSubRowResult(row.getValue(column.id), isMultiple, entry.id),
        ),
        subRows,
      })
    }

    return definition.aggregate(context)
  }

  if (!isMultiple) {
    return entries[0] ? execute(entries[0]) : undefined
  }

  const result = makeObjectMap<unknown>()
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    if (entry.id !== undefined) {
      result[entry.id] = execute(entry)
    }
  }
  return result
}

/** Implements `column.getAggregationValue(options?)` and its default cache. */
export function column_getAggregationValue<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
  options?: AggregationValueOptions<TFeatures, TData>,
): ColumnAggregationValue<TFeatures> {
  const rows = options?.rows
  const resolvedMaxDepth = resolveMaxAggregationDepth(
    options?.maxDepth ?? column.columnDef.maxAggregationDepth,
  )
  const providedResult = getProvidedAggregation(column, resolvedMaxDepth, rows)

  if (providedResult) return providedResult.value as ColumnAggregationValue<TFeatures>
  if (column.table.options.manualAggregation) return undefined

  if (rows !== undefined) {
    return aggregateColumnValue({
      column: column as unknown as Column<TFeatures, TData, unknown>,
      maxDepth: resolvedMaxDepth,
      rows,
    }) as ColumnAggregationValue<TFeatures>
  }

  return getCachedAggregationValue(column, resolvedMaxDepth) as ColumnAggregationValue<TFeatures>
}

/** Asks the `getAggregationValue` of the column definition, for example for a server total. */
function getProvidedAggregation<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(
  column: Column_Internal<TFeatures, TData, TValue>,
  maxDepth: number,
  rows: AggregationValueContext<TFeatures, TData, TValue>['rows'],
): AggregationValueResult | undefined {
  // `ValueMember` stays deferred for a generic `TValue`. Only `AnyValue` selects the erased
  // callback, and `table_getAllColumns` gives `unknown` for that def.
  const getAggregationValue = column.columnDef.getAggregationValue as
    | ((
        context: AggregationValueContext<TFeatures, TData, TValue>,
      ) => AggregationValueResult | undefined)
    | undefined
  return getAggregationValue?.({
    column: column as unknown as Column<TFeatures, TData, TValue>,
    maxDepth,
    rows,
    table: column.table as unknown as Table<TFeatures, TData>,
  })
}

/** The value of all the rows. It stays in the cache until the rows or the options change. */
function getCachedAggregationValue<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData,
>(column: Column_Internal<TFeatures, TData, TValue>, maxDepth: number): unknown {
  const model = column.table.getPreGroupedRowModel()
  const previous = (column as typeof column & AggregationColumnCaches)._aggregationValueCache
  const registry = column.table._rowModelFns.aggregationFns
  const aggregationFnOption = aggregationOption(column)

  if (
    previous &&
    previous.dependency === model &&
    previous.maxDepth === maxDepth &&
    previous.registry === registry &&
    previous.aggregationFnOption === aggregationFnOption
  ) {
    return previous.value
  }

  const value = aggregateColumnValue({
    column: column as unknown as Column<TFeatures, TData, unknown>,
    maxDepth,
    rows: model.rows,
    uniqueRows: true,
  })
  ;(column as typeof column & AggregationColumnCaches)._aggregationValueCache = {
    aggregationFnOption,
    dependency: model,
    maxDepth,
    registry,
    value,
  } satisfies AggregationCacheEntry
  return value
}

/** Implements `cell.getIsAggregated()` for synthetic grouped rows. */
export function cell_getIsAggregated<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(cell: Cell<TFeatures, TData, TValue>) {
  const groupingColumnId = groupingColumnIdOf(cell.row)
  if (!groupingColumnId || groupingColumnId === cell.column.id) return false

  const grouping = cell.column.table.atoms.grouping?.get?.() as Array<string> | undefined
  if (grouping?.includes(cell.column.id)) return false

  return column_getAggregationFns(cell.column).some(entry => !!entry.aggregationFn)
}

/** Formats the default scalar or keyed aggregated-cell representation. */
export function formatAggregatedCellValue(value: unknown, option: unknown): string | null {
  if (value == null) return null

  if (Array.isArray(option) && typeof value === 'object') {
    const entries = Object.keys(value)
    return entries
      .map(key => `${key}: ${String((value as Record<string, unknown>)[key])}`)
      .join(', ')
  }

  return String(value)
}
