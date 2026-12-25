// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/row-sorting/createSortedRowModel.ts @ 9.3.1.
import { copyInstancePropertiesWithoutMemos, skipFirstRun, tableMemo } from '../../utils.ts'
import { autoResetPageIndex } from '../../core/featureStubs.ts'
import { column_getCanSort, column_getSortFn } from './rowSortingFeature.utils.ts'
import type { Column_Internal } from '../../types/Column.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types.ts'
import type { Table, Table_Internal } from '../../types/Table.ts'
import type { Row } from '../../types/Row.ts'
import type { SortFn, SortingState } from './rowSortingFeature.types.ts'
import type { RowData } from '../../types/type-utils.ts'

/**
 * Creates a memoized sorted row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 *
 * Register the sorting functions you use with the `sortFns` slot on the
 * `features` option:
 * `tableFeatures({ rowSortingFeature, sortedRowModel: createSortedRowModel(), sortFns: { alphanumeric: sortFn_alphanumeric } })`.
 * Importing individual `sortFn_*` functions keeps unused built-ins out of
 * your bundle; sorting functions passed directly to the `sortFn` column
 * option need no registration at all.
 */
export function createSortedRowModel<TFeatures extends TableFeatures, TData extends RowData>(): (
  table: Table<TFeatures, TData>,
) => () => RowModel<TFeatures, TData> {
  return _table => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'rowSortingFeature',
      table,
      fnName: 'table.getSortedRowModel',
      memoDeps: () => [table.atoms.sorting?.get(), table.getPreSortedRowModel()],
      fn: () => _createSortedRowModel(table),
      onAfterUpdate: skipFirstRun(() => autoResetPageIndex(table)),
    })
  }
}

interface ResolvedSort<TFeatures extends TableFeatures, TData extends RowData> {
  id: string
  desc?: boolean
  sortUndefined?: false | -1 | 1 | 'first' | 'last'
  invertSorting?: boolean
  sortFn: SortFn<TFeatures, TData>
}

/** Reads the options of the columns that sort, in the order of the sorting state. */
function resolveSorting<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  sorting: SortingState,
): Array<ResolvedSort<TFeatures, TData>> {
  // Filter out sortings that correspond to non existing columns
  const availableSorting = sorting.filter(sort => {
    const column = table.getColumn(sort.id)
    return column ? column_getCanSort(column) : false
  })
  const resolvedSorting: Array<ResolvedSort<TFeatures, TData>> = []

  for (let i = 0; i < availableSorting.length; i++) {
    const sortEntry = availableSorting[i]!
    const column: Column_Internal<TFeatures, TData> | undefined = table.getColumn(sortEntry.id)
    if (!column) {
      continue
    }

    resolvedSorting.push({
      id: sortEntry.id,
      desc: sortEntry.desc,
      sortUndefined: column.columnDef.sortUndefined,
      invertSorting: column.columnDef.invertSorting,
      sortFn: column_getSortFn(column),
    })
  }

  return resolvedSorting
}

/** All sorting ints are in ascending order. This takes care of desc and inversion. */
function applyDirection<TFeatures extends TableFeatures, TData extends RowData>(
  sortEntry: ResolvedSort<TFeatures, TData>,
  sortInt: number,
): number {
  if (sortEntry.desc) {
    sortInt *= -1
  }

  if (sortEntry.invertSorting) {
    sortInt *= -1
  }

  return sortInt
}

/** The order when only one of the two values is undefined. 'first' and 'last' ignore desc. */
function compareUndefined<TFeatures extends TableFeatures, TData extends RowData>(
  sortEntry: ResolvedSort<TFeatures, TData>,
  sortUndefined: -1 | 1 | 'first' | 'last',
  aUndefined: boolean,
): number {
  if (sortUndefined === 'first') return aUndefined ? -1 : 1
  if (sortUndefined === 'last') return aUndefined ? 1 : -1
  return applyDirection(sortEntry, aUndefined ? sortUndefined : -sortUndefined)
}

function compareRowsBy<TFeatures extends TableFeatures, TData extends RowData>(
  sortEntry: ResolvedSort<TFeatures, TData>,
  rowA: Row<TFeatures, TData>,
  rowB: Row<TFeatures, TData>,
): number {
  const sortUndefined = sortEntry.sortUndefined

  if (sortUndefined) {
    const aValue = rowA.getValue(sortEntry.id)
    const bValue = rowB.getValue(sortEntry.id)

    const aUndefined = aValue === undefined
    const bUndefined = bValue === undefined

    if (aUndefined && bUndefined) return 0
    if (aUndefined || bUndefined) return compareUndefined(sortEntry, sortUndefined, aUndefined)
  }

  return applyDirection(sortEntry, sortEntry.sortFn(rowA, rowB, sortEntry.id))
}

function _createSortedRowModel<TFeatures extends TableFeatures, TData extends RowData = RowData>(
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  const preSortedRowModel = table.getPreSortedRowModel()
  const sorting = table.atoms.sorting?.get()

  if (!preSortedRowModel.rows.length || !sorting?.length) {
    return preSortedRowModel
  }

  const sortedFlatRows: Array<Row<TFeatures, TData>> = []

  const resolvedSorting = resolveSorting(table, sorting)

  if (!resolvedSorting.length) {
    return preSortedRowModel
  }

  const compareRows = (rowA: Row<TFeatures, TData>, rowB: Row<TFeatures, TData>) => {
    for (let i = 0; i < resolvedSorting.length; i++) {
      const sortInt = compareRowsBy(resolvedSorting[i]!, rowA, rowB)
      if (sortInt !== 0) return sortInt
    }

    return rowA.index - rowB.index
  }

  const sortData = (
    rows: Array<Row<TFeatures, TData>>,
  ): {
    rows: Array<Row<TFeatures, TData>>
    changed: boolean
  } => {
    const sortedData = rows.slice()

    sortedData.sort(compareRows)
    let changed = false

    // If there are sub-rows, sort them. Clone only rows that need mutation
    // (i.e. have subRows) so we don't corrupt the source row model.
    for (let i = 0; i < sortedData.length; i++) {
      const row = sortedData[i]!
      if (row !== rows[i]) {
        changed = true
      }

      // Take this row's slot before descending, so a parent stays ahead of
      // its own sub-rows in flatRows.
      const flatIndex = sortedFlatRows.length
      sortedFlatRows.push(row)

      if (row.subRows.length) {
        const sortedSubRows = sortData(row.subRows)

        if (sortedSubRows.changed) {
          // Preserve prototype chain so methods like getValue() remain accessible
          const cloned = Object.create(Object.getPrototypeOf(row))
          copyInstancePropertiesWithoutMemos(cloned, row)
          cloned.subRows = sortedSubRows.rows
          sortedData[i] = cloned
          sortedFlatRows[flatIndex] = cloned
          changed = true
        }
      }
    }

    return { rows: sortedData, changed }
  }

  return {
    rows: sortData(preSortedRowModel.rows).rows,
    flatRows: sortedFlatRows,
    rowsById: preSortedRowModel.rowsById,
  }
}
