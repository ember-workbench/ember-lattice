// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/column-faceting/createFacetedMinMaxValues.ts @ 9.3.1.
import { callMemoOrStaticFn, tableMemo } from '../../utils.ts'
import { getFacetedColumnIds } from '../../core/featureStubs.ts'
import {
  column_getFacetedRowModel,
  table_getGlobalFacetedRowModel,
} from './columnFacetingFeature.utils.ts'
import type { Row } from '../../types/Row.ts'
import type { Table, Table_Internal } from '../../types/Table.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { RowData } from '../../types/type-utils.ts'

/**
 * Creates a memoized faceted min max values helper for faceted filtering.
 *
 * The returned function derives facet data from the table row model and relevant filter state so filter UIs can display available values.
 */
export function createFacetedMinMaxValues<
  TFeatures extends TableFeatures,
  TData extends RowData = RowData,
>(): (table: Table<TFeatures, TData>, columnId: string) => () => undefined | [number, number] {
  return (_table, columnId) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'columnFacetingFeature',
      fn: flatRows => _createFacetedMinMaxValues(table, columnId, flatRows),
      fnName: 'table.getFacetedMinMaxValues',
      memoDeps: () => {
        if (columnId === '__global__') {
          return [
            callMemoOrStaticFn(table, 'getGlobalFacetedRowModel', table_getGlobalFacetedRowModel)
              .flatRows,
          ]
        }
        const column = table.getColumn(columnId)
        if (!column) return [table.getPreFilteredRowModel().flatRows]
        return [
          callMemoOrStaticFn(column, 'getFacetedRowModel', column_getFacetedRowModel, table)
            .flatRows,
        ]
      },
      table,
    })
  }
}

function _createFacetedMinMaxValues<
  TFeatures extends TableFeatures,
  TData extends RowData = RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  columnId: string,
  flatRows: Array<Row<TFeatures, TData>>,
): undefined | [number, number] {
  if (!flatRows.length) return undefined

  const columnIds = getFacetedColumnIds(table, columnId)

  let facetedMinValue = Number.POSITIVE_INFINITY
  let facetedMaxValue = Number.NEGATIVE_INFINITY
  let foundAny = false

  for (let i = 0; i < flatRows.length; i++) {
    for (let c = 0; c < columnIds.length; c++) {
      const value = Number(flatRows[i]!.getValue(columnIds[c]!))
      if (Number.isNaN(value)) continue
      foundAny = true
      if (value < facetedMinValue) facetedMinValue = value
      if (value > facetedMaxValue) facetedMaxValue = value
    }
  }

  if (!foundAny) return undefined
  return [facetedMinValue, facetedMaxValue]
}
