// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/column-faceting/createFacetedRowModel.ts @ 9.3.1.
import { tableMemo } from '../../utils.ts'
import {
  filterRows,
  isGlobalFilterSet,
  passesFilters,
} from '../column-filtering/filterRowsUtils.ts'
import type { Table, Table_Internal } from '../../types/Table.ts'
import type { ColumnFiltersState } from '../column-filtering/columnFilteringFeature.types.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types.ts'
import type { RowData } from '../../types/type-utils.ts'

/**
 * Creates a memoized faceted row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 */
export function createFacetedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = RowData,
>(): (table: Table<TFeatures, TData>, columnId: string) => () => RowModel<TFeatures, TData> {
  return (_table, columnId) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'columnFacetingFeature',
      table,
      fnName: 'createFacetedRowModel',
      memoDeps: () => [
        table.getPreFilteredRowModel(),
        table.atoms.columnFilters?.get(),
        table.atoms.globalFilter?.get(),
        table.getFilteredRowModel(),
      ],
      fn: (preRowModel, columnFilters, globalFilter) => {
        if (!preRowModel.rows.length) return preRowModel
        const filterableIds = getOtherFilterIds(columnId, columnFilters, globalFilter)
        return filterableIds.length
          ? filterRows(preRowModel.rows, passesFilters(filterableIds), table)
          : preRowModel
      },
    })
  }
}

/** The ids of all the active filters, without the filter of the column itself. */
function getOtherFilterIds(
  columnId: string,
  columnFilters: ColumnFiltersState | undefined,
  globalFilter: unknown,
): Array<string> {
  const filterableIds: Array<string> = []
  if (columnFilters) {
    for (let i = 0; i < columnFilters.length; i++) {
      const id = columnFilters[i]!.id
      if (id !== columnId) filterableIds.push(id)
    }
  }
  // The global context excludes the global filter itself, mirroring how a
  // column's faceted model excludes that column's own filter
  if (isGlobalFilterSet(globalFilter) && columnId !== '__global__') filterableIds.push('__global__')

  return filterableIds
}
