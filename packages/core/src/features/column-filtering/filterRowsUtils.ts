// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/column-filtering/filterRowsUtils.ts @ 9.3.1.
import { constructRow } from '../../core/rows/constructRow.ts'
import { makeObjectMap } from '../../utils.ts'
import type { Row_ColumnFiltering } from './columnFilteringFeature.types.ts'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types.ts'
import type { Row } from '../../types/Row.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { RowData } from '../../types/type-utils.ts'

type FilteredRow<TFeatures extends TableFeatures, TData extends RowData> = Row<TFeatures, TData> &
  Partial<Row_ColumnFiltering<TFeatures, TData>>

export function isGlobalFilterSet(globalFilter: unknown): boolean {
  return globalFilter !== undefined && globalFilter !== null && globalFilter !== ''
}

/** Makes the test of a row against the tags of the filters in `filterIds`. */
export function passesFilters(filterIds: ReadonlyArray<string>) {
  return <TFeatures extends TableFeatures, TData extends RowData>(
    row: FilteredRow<TFeatures, TData>,
  ): boolean => {
    // Horizontally filter rows through each column
    for (let i = 0; i < filterIds.length; i++) {
      if (row.columnFilters?.[filterIds[i]!] === false) {
        return false
      }
    }
    return true
  }
}

/** Copies a row without its sub-rows, and keeps the tags of the filters. */
function copyRow<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  row: FilteredRow<TFeatures, TData>,
): FilteredRow<TFeatures, TData> {
  const newRow: FilteredRow<TFeatures, TData> = constructRow(
    table,
    row.id,
    row.original,
    row.index,
    row.depth,
    undefined,
    row.parentId,
  )
  newRow.columnFilters = row.columnFilters
  newRow.columnFiltersMeta = row.columnFiltersMeta
  return newRow
}

/**
 * Filters a row model with the supplied row predicate.
 *
 * The helper supports both filtering from leaf rows upward and filtering parents before descendants, depending on table options.
 */
export function filterRows<TFeatures extends TableFeatures, TData extends RowData>(
  rows: Array<Row<TFeatures, TData>>,
  filterRowImpl: (row: Row<TFeatures, TData>) => boolean,
  table: Table_Internal<TFeatures, TData>,
) {
  if (table.options.filterFromLeafRows) {
    return filterRowModelFromLeafs(rows, filterRowImpl, table)
  }

  return filterRowModelFromRoot(rows, filterRowImpl, table)
}

function filterRowModelFromLeafs<TFeatures extends TableFeatures, TData extends RowData>(
  rowsToFilter: Array<Row<TFeatures, TData>>,
  filterRow: (row: Row<TFeatures, TData>) => boolean,
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  const newFilteredFlatRows: Array<Row<TFeatures, TData>> = []
  const newFilteredRowsById = makeObjectMap<Row<TFeatures, TData>>()
  const maxDepth = table.options.maxLeafRowFilterDepth ?? 100

  const recurseFilterRows = (
    rowsToFilter: Array<Row<TFeatures, TData> & Partial<Row_ColumnFiltering<TFeatures, TData>>>,
    depth = 0,
  ) => {
    const filteredRows: Array<Row<TFeatures, TData>> &
      Partial<Row_ColumnFiltering<TFeatures, TData>> = []

    // Filter from children up first
    for (const row of rowsToFilter) {
      const newRow = copyRow(table, row)

      if (row.subRows.length && depth < maxDepth) {
        newRow.subRows = recurseFilterRows(row.subRows, depth + 1)

        if (newRow.subRows.length || filterRow(newRow)) {
          filteredRows.push(newRow)
        }
      } else if (filterRow(newRow)) {
        newRow.subRows = row.subRows
        filteredRows.push(newRow)
      }
    }

    return filteredRows
  }

  const rows = recurseFilterRows(rowsToFilter)
  addSubRowsToFlatArrays(rows, newFilteredFlatRows, newFilteredRowsById)

  return {
    rows,
    flatRows: newFilteredFlatRows,
    rowsById: newFilteredRowsById,
  }
}

function filterRowModelFromRoot<TFeatures extends TableFeatures, TData extends RowData>(
  rowsToFilter: Array<Row<TFeatures, TData>>,
  filterRow: (row: Row<TFeatures, TData>) => boolean,
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  const newFilteredFlatRows: Array<Row<TFeatures, TData>> = []
  const newFilteredRowsById = makeObjectMap<Row<TFeatures, TData>>()
  const maxDepth = table.options.maxLeafRowFilterDepth ?? 100

  // Filters top level and nested rows
  const recurseFilterRows = (rowsToFilter: Array<Row<TFeatures, TData>>, depth = 0) => {
    // Filter from parents downward first

    const filteredRows: Array<Row<TFeatures, TData>> = []

    // Apply the filter to any subRows
    for (const row of rowsToFilter) {
      if (!filterRow(row)) continue

      const recurses = row.subRows.length > 0 && depth < maxDepth
      const newRow = recurses ? copyRow(table, row) : row
      filteredRows.push(newRow)
      newFilteredFlatRows.push(newRow)
      newFilteredRowsById[newRow.id] = newRow

      if (recurses) {
        newRow.subRows = recurseFilterRows(row.subRows, depth + 1)
      } else if (row.subRows.length && depth >= maxDepth) {
        // When maxLeafRowFilterDepth stops the recursion, the kept row's
        // subtree stays visible through row.subRows, so those descendants
        // must still enter flatRows and rowsById to keep the flat
        // representation (and anything derived from it, like facet counts)
        // consistent with the visible tree
        addSubRowsToFlatArrays(row.subRows, newFilteredFlatRows, newFilteredRowsById)
      }
    }

    return filteredRows
  }

  return {
    rows: recurseFilterRows(rowsToFilter),
    flatRows: newFilteredFlatRows,
    rowsById: newFilteredRowsById,
  }
}

function addSubRowsToFlatArrays<TFeatures extends TableFeatures, TData extends RowData>(
  subRows: Array<Row<TFeatures, TData>>,
  flatRows: Array<Row<TFeatures, TData>>,
  rowsById: Record<string, Row<TFeatures, TData>>,
): void {
  for (const subRow of subRows) {
    flatRows.push(subRow)
    rowsById[subRow.id] = subRow
    if (subRow.subRows.length) {
      addSubRowsToFlatArrays(subRow.subRows, flatRows, rowsById)
    }
  }
}
