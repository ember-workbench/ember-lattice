// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/column-grouping/createGroupedRowModel.ts @ 9.3.1.
import { hasOwn, makeObjectMap, tableMemo } from '../../utils.ts'
import { constructRow } from '../../core/rows/constructRow.ts'
import { table_getColumn } from '../../core/columns/coreColumnsFeature.utils.ts'
import { normalizeUniqueAggregationRows } from '../row-aggregation/rowAggregationFeature.utils.ts'
import {
  autoResetExpanded,
  autoResetPageIndex,
  getAggregateColumnValue,
} from '../../core/featureStubs.ts'
import type { Row_ColumnGrouping } from './columnGroupingFeature.types.ts'
import type { Column, Column_Internal } from '../../types/Column.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types.ts'
import type { Table, Table_Internal } from '../../types/Table.ts'
import type { Row } from '../../types/Row.ts'
import type { RowData } from '../../types/type-utils.ts'

// The row aggregation feature owns this cache; grouping fills it only when that feature is registered.
type AggregationCacheRow = { _aggregationValuesCache?: Record<string, unknown> }

/**
 * Creates a memoized grouped row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 *
 * When rowAggregationFeature is also registered, grouped rows use its shared
 * executor for non-group values. Grouping remains useful without aggregation.
 */
export function createGroupedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = RowData,
>(): (table: Table<TFeatures, TData>) => () => RowModel<TFeatures, TData> {
  return _table => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    let hasAutoResetDependencies = false
    let previousGrouping: unknown
    let previousPreGroupedRowModel: RowModel<TFeatures, TData> | undefined
    let wasGrouped = false

    return tableMemo({
      feature: 'columnGroupingFeature',
      table,
      fnName: 'table.getGroupedRowModel',
      memoDeps: () => [
        table.atoms.grouping?.get(),
        table.getPreGroupedRowModel(),
        table.options.columns,
        // Lattice: the Values zone aggregates (`valuesAggregation.ts`).
        table.atoms.columnPivoting?.get()?.values,
      ],
      fn: () => {
        // Lattice: a grouped pass writes the group id in the core rows. A row that a filter
        // removes later is not in the next pass, and must not keep the id of a lost group.
        if (wasGrouped) resetRowRelationships(table.getCoreRowModel().rows, 0, undefined)
        const rowModel = table.getPreGroupedRowModel()
        const grouped = _createGroupedRowModel(table)
        wasGrouped = grouped !== rowModel
        return grouped
      },
      onAfterUpdate: () => {
        const grouping = table.atoms.grouping?.get()
        const preGroupedRowModel = table.getPreGroupedRowModel()
        // The first computation is not a change; auto-resets fire only once
        // a previously observed grouping or pre-grouped row model differs.
        const rowInputsChanged =
          hasAutoResetDependencies &&
          (grouping !== previousGrouping || preGroupedRowModel !== previousPreGroupedRowModel)

        previousGrouping = grouping
        previousPreGroupedRowModel = preGroupedRowModel
        hasAutoResetDependencies = true

        // Column definitions participate in grouped-row computation (for
        // grouping and aggregation metadata), but changing only their
        // reference does not change which rows belong on the current page or
        // which group ids are expanded.
        if (rowInputsChanged) {
          autoResetExpanded(table)
          autoResetPageIndex(table)
        }
      },
    })
  }
}

function _createGroupedRowModel<TFeatures extends TableFeatures, TData extends RowData = RowData>(
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  const rowModel = table.getPreGroupedRowModel()
  const grouping = table.atoms.grouping?.get()

  if (!rowModel.rows.length || !grouping?.length) {
    // A previous grouped pass rewrote depth/parentId on these shared row
    // objects, shifting the whole tree down by the number of grouping levels.
    // Restore the natural relationships all the way down, not just at the
    // top level.
    resetRowRelationships(rowModel.rows, 0, undefined)
    return rowModel
  }

  // Filter the grouping list down to columns that exist
  const existingGrouping = grouping.filter(columnId => table_getColumn(table, columnId))

  const groupedFlatRows: Array<Row<TFeatures, TData>> & Partial<Row_ColumnGrouping> = []
  const groupedRowsById = makeObjectMap<Row<TFeatures, TData>>()

  // Recursively group the data
  const groupUpRecursively = (rows: Array<Row<TFeatures, TData>>, depth = 0, parentId?: string) => {
    // Grouping depth has been met
    // Stop grouping and simply rewrite the depth and row relationships
    if (depth >= existingGrouping.length) {
      return rows.map(row => {
        row.depth = depth

        groupedFlatRows.push(row)
        groupedRowsById[row.id] = row

        if (row.subRows.length) {
          row.subRows = groupUpRecursively(row.subRows, depth + 1, row.id)
        }

        return row
      })
    }

    const columnId = existingGrouping[depth] as string

    // Group the rows together for this level
    const rowGroupsMap = groupBy(table, rows, columnId)

    // Perform aggregations for each group
    const aggregatedGroupedRows = Array.from(rowGroupsMap.entries()).map(
      ([groupingValue, groupedRows], index) => {
        let id = `${columnId}:${groupingValue}`
        id = parentId ? `${parentId}>${id}` : id

        // Reserve this group's position before its descendants are built.
        const flatIndex = groupedFlatRows.length
        groupedFlatRows.push(undefined as unknown as Row<TFeatures, TData>)

        // First, Recurse to group sub rows before aggregation
        const subRows = groupUpRecursively(groupedRows, depth + 1, id)

        subRows.forEach(subRow => {
          subRow.parentId = id
        })

        // Rows produced by groupBy are disjoint members of the pre-grouped
        // row tree, so the duplicate-id guard is unnecessary; flat groups
        // reuse the partition array as-is.
        const leafRows = normalizeUniqueAggregationRows(groupedRows, Infinity) as Array<
          Row<TFeatures, TData>
        >

        const row = constructRow(
          table,
          id,
          leafRows[0]!.original,
          index,
          depth,
          undefined,
          parentId,
        ) as Row<TFeatures, TData> & Partial<Row_ColumnGrouping>

        Object.assign(row, {
          groupingColumnId: columnId,
          groupingValue,
          subRows,
          leafRows,
          getValue: (colId: string) => {
            const groupingIndex = existingGrouping.indexOf(colId)

            // The active grouping column and ancestor grouping columns expose
            // their inherited grouping values. Columns grouped at deeper
            // levels are still eligible for aggregation here.
            if (groupingIndex !== -1 && groupingIndex <= depth) {
              if (hasOwn(row._valuesCache, colId)) {
                return row._valuesCache[colId]
              }

              return cacheGroupingValue(row, groupedRows, colId)
            }

            const aggregationCache = (row as AggregationCacheRow)._aggregationValuesCache
            if (aggregationCache && hasOwn(aggregationCache, colId)) {
              return aggregationCache[colId]
            }

            return aggregateGroupValue(table, colId, { row, subRows, groupedRows })
          },
        })

        groupedFlatRows[flatIndex] = row
        groupedRowsById[id] = row

        return row
      },
    )

    return aggregatedGroupedRows
  }

  const groupedRows = groupUpRecursively(rowModel.rows, 0)

  return {
    rows: groupedRows,
    flatRows: groupedFlatRows,
    rowsById: groupedRowsById,
  }
}

/** Reads the value that the rows of a group share. */
function cacheGroupingValue<TFeatures extends TableFeatures, TData extends RowData>(
  row: Row<TFeatures, TData>,
  groupedRows: Array<Row<TFeatures, TData>>,
  columnId: string,
): unknown {
  if (groupedRows[0]) {
    row._valuesCache[columnId] = groupedRows[0].getValue(columnId) ?? undefined
  }

  return row._valuesCache[columnId]
}

function aggregateGroupValue<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  columnId: string,
  group: {
    row: Row<TFeatures, TData>
    subRows: Array<Row<TFeatures, TData>>
    groupedRows: Array<Row<TFeatures, TData>>
  },
): unknown {
  // rowAggregationFeature provides the executor, so grouping
  // without aggregation never bundles it
  const aggregate = getAggregateColumnValue(table)
  const column = table.getColumn(columnId) as Column<TFeatures, TData, unknown> & {
    getAggregationFns?: unknown
  }
  if (!aggregate || typeof column.getAggregationFns !== 'function') {
    return undefined
  }

  const cache = ((group.row as AggregationCacheRow)._aggregationValuesCache ??= makeObjectMap())
  cache[columnId] = aggregate({
    subRows: group.subRows,
    column,
    groupingRow: group.row,
    rows: group.groupedRows,
    uniqueRows: true,
  })
  return cache[columnId]
}

function resetRowRelationships<TFeatures extends TableFeatures, TData extends RowData>(
  rows: Array<Row<TFeatures, TData>>,
  depth: number,
  parentId: string | undefined,
) {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    row.depth = depth
    row.parentId = parentId
    if (row.subRows.length) {
      resetRowRelationships(row.subRows, depth + 1, row.id)
    }
  }
}

function groupBy<TFeatures extends TableFeatures, TData extends RowData = RowData>(
  table: Table_Internal<TFeatures, TData>,
  rows: Array<Row<TFeatures, TData>>,
  columnId: string,
) {
  const groupMap = new Map<unknown, Array<Row<TFeatures, TData>>>()

  // Resolve the column once instead of per row: `table.getColumn` goes
  // through the memoized-API dispatcher, which is far too expensive to sit
  // inside this per-row loop. The branches below mirror
  // `row_getGroupingValue`'s caching contract exactly.
  const column = table_getColumn(table, columnId) as
    Column_Internal<TFeatures, TData, unknown> | undefined
  const getGroupingValue = column?.columnDef.getGroupingValue

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!
    let groupingValue
    if (getGroupingValue) {
      const cache = (row as Partial<Row_ColumnGrouping>)._groupingValuesCache
      if (cache && hasOwn(cache, columnId)) {
        groupingValue = cache[columnId]
      } else if (cache) {
        groupingValue = cache[columnId] = getGroupingValue(row.original, row.index, row)
      }
    } else {
      groupingValue = row.getValue(columnId)
    }

    const resKey = `${groupingValue}`
    const previous = groupMap.get(resKey)
    if (!previous) {
      groupMap.set(resKey, [row])
    } else {
      previous.push(row)
    }
  }

  return groupMap
}
