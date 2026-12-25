// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/column-filtering/createFilteredRowModel.ts @ 9.3.1.
import { makeObjectMap, skipFirstRun, tableMemo } from '../../utils.ts'
import { table_getColumn } from '../../core/columns/coreColumnsFeature.utils.ts'
import {
  autoResetPageIndex,
  getCanGlobalFilter,
  getGlobalFilterFn,
} from '../../core/featureStubs.ts'
import { filterRows, isGlobalFilterSet, passesFilters } from './filterRowsUtils.ts'
import { column_getFilterFn } from './columnFilteringFeature.utils.ts'
import type { RowData } from '../../types/type-utils.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types.ts'
import type { Table, Table_Internal } from '../../types/Table.ts'
import type { Row } from '../../types/Row.ts'
import type {
  ColumnFiltersState,
  ResolvedColumnFilter,
  Row_ColumnFiltering,
} from './columnFilteringFeature.types.ts'

/**
 * Creates a memoized filtered row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 *
 * Register the filter functions you use with the `filterFns` slot on the
 * `features` option:
 * `tableFeatures({ columnFilteringFeature, filteredRowModel: createFilteredRowModel(), filterFns: { includesString: filterFn_includesString } })`.
 * Importing individual `filterFn_*` functions keeps unused built-ins out of
 * your bundle; filter functions passed directly to the `filterFn` column
 * option need no registration at all.
 */
export function createFilteredRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = RowData,
>(): (table: Table<TFeatures, TData>) => () => RowModel<TFeatures, TData> {
  return _table => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'columnFilteringFeature',
      table,
      fnName: 'table.getFilteredRowModel',
      memoDeps: () => [
        table.getPreFilteredRowModel(),
        table.atoms.columnFilters?.get(),
        table.atoms.globalFilter?.get(),
      ],
      fn: () => _createFilteredRowModel(table),
      onAfterUpdate: skipFirstRun(() => autoResetPageIndex(table)),
    })
  }
}

type FilteredRow<TFeatures extends TableFeatures, TData extends RowData> = Row<TFeatures, TData> &
  Partial<Row_ColumnFiltering<TFeatures, TData>>

function clearFilterTags<TFeatures extends TableFeatures, TData extends RowData>(
  row: FilteredRow<TFeatures, TData>,
) {
  row.columnFilters = makeObjectMap()
  row.columnFiltersMeta = makeObjectMap()
}

function resolveColumnFilters<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  columnFilters: ColumnFiltersState | undefined,
): Array<ResolvedColumnFilter<TFeatures, TData>> {
  const resolved: Array<ResolvedColumnFilter<TFeatures, TData>> = []

  columnFilters?.forEach(columnFilter => {
    const column = table_getColumn(table, columnFilter.id)

    if (!column) {
      return
    }

    const filterFn = column_getFilterFn(column)

    // A dev warning has already fired in column_getFilterFn; ignore the
    // filter instead of crashing when its filter fn is not registered.
    if (!filterFn) {
      return
    }

    resolved.push({
      id: columnFilter.id,
      filterFn,
      resolvedValue: filterFn.resolveFilterValue?.(columnFilter.value) ?? columnFilter.value,
    })
  })

  return resolved
}

/** The global filter, one time for each column that it searches. */
function resolveGlobalFilters<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  globalFilter: unknown,
): Array<ResolvedColumnFilter<TFeatures, TData>> {
  const globalFilterFn = getGlobalFilterFn(table)
  if (!globalFilterFn) return []

  return table
    .getAllLeafColumns()
    .filter(getCanGlobalFilter)
    .map(column => ({
      id: column.id,
      filterFn: globalFilterFn,
      resolvedValue: globalFilterFn.resolveFilterValue?.(globalFilter) ?? globalFilter,
    }))
}

/** Runs one filter on a row. The filter can add meta data for its column. */
function runFilter<TFeatures extends TableFeatures, TData extends RowData>(
  row: FilteredRow<TFeatures, TData>,
  filter: ResolvedColumnFilter<TFeatures, TData>,
) {
  const id = filter.id
  return filter.filterFn(row, id, filter.resolvedValue, filterMeta => {
    if (!row.columnFiltersMeta) {
      row.columnFiltersMeta = makeObjectMap()
    }
    row.columnFiltersMeta[id] = filterMeta
  })
}

/** Tags a row with the result of each column filter and of the global filter. */
function tagRow<TFeatures extends TableFeatures, TData extends RowData>(
  row: FilteredRow<TFeatures, TData>,
  columnFilters: Array<ResolvedColumnFilter<TFeatures, TData>>,
  globalFilters: Array<ResolvedColumnFilter<TFeatures, TData>>,
) {
  clearFilterTags(row)

  for (let i = 0; i < columnFilters.length; i++) {
    const filter = columnFilters[i]!
    const passes = runFilter(row, filter)
    row.columnFilters![filter.id] = passes
  }

  if (!globalFilters.length) return

  // The first column that passes is sufficient for the global filter
  let passesGlobal = false
  for (let i = 0; i < globalFilters.length && !passesGlobal; i++) {
    passesGlobal = !!runFilter(row, globalFilters[i]!)
  }
  row.columnFilters!.__global__ = passesGlobal
}

function _createFilteredRowModel<TFeatures extends TableFeatures, TData extends RowData = RowData>(
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  const rowModel = table.getPreFilteredRowModel()
  const columnFilters = table.atoms.columnFilters?.get()
  const globalFilter = table.atoms.globalFilter?.get()
  const hasGlobalFilter = isGlobalFilterSet(globalFilter)
  const flatRows = rowModel.flatRows as Array<FilteredRow<TFeatures, TData>>

  if (!rowModel.rows.length || (!columnFilters?.length && !hasGlobalFilter)) {
    for (let i = 0; i < flatRows.length; i++) {
      clearFilterTags(flatRows[i]!)
    }
    return rowModel
  }

  const resolvedColumnFilters = resolveColumnFilters(table, columnFilters)
  const filterableIds = columnFilters?.map(d => d.id) ?? []

  // A global filter value only exists when globalFilteringFeature is
  // registered, so its global filter fn is resolved only when one is set
  const resolvedGlobalFilters = hasGlobalFilter ? resolveGlobalFilters(table, globalFilter) : []
  if (resolvedGlobalFilters.length) {
    filterableIds.push('__global__')
  }

  // Flag the pre-filtered row model with each filter state
  for (let i = 0; i < flatRows.length; i++) {
    tagRow(flatRows[i]!, resolvedColumnFilters, resolvedGlobalFilters)
  }

  // Filter final rows using all of the active filters
  return filterRows(rowModel.rows, passesFilters(filterableIds), table)
}
