// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/column-faceting/createFacetedUniqueValues.ts @ 9.3.1.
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
 * Creates a memoized faceted unique values helper for faceted filtering.
 *
 * The returned function derives facet data from the table row model and relevant filter state so filter UIs can display available values.
 */
export function createFacetedUniqueValues<
  TFeatures extends TableFeatures,
  TData extends RowData = RowData,
>(): (table: Table<TFeatures, TData>, columnId: string) => () => Map<unknown, number> {
  return (_table, columnId) => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'columnFacetingFeature',
      table,
      fnName: 'table.getFacetedUniqueValues',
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
      fn: flatRows => _createFacetedUniqueValues(table, columnId, flatRows),
    })
  }
}

function _createFacetedUniqueValues<
  TFeatures extends TableFeatures,
  TData extends RowData = RowData,
>(
  table: Table_Internal<TFeatures, TData>,
  columnId: string,
  flatRows: Array<Row<TFeatures, TData>>,
): Map<unknown, number> {
  const columnIds = getFacetedColumnIds(table, columnId)

  const facetedUniqueValues = new Map<unknown, number>()

  for (let i = 0; i < flatRows.length; i++) {
    for (let c = 0; c < columnIds.length; c++) {
      // the declared return type is Array, but rows return undefined for
      // columns without an accessor (e.g. display columns)
      const values = flatRows[i]!.getUniqueValues(columnIds[c]!) as Array<unknown> | undefined
      if (!values) continue

      for (let j = 0; j < values.length; j++) {
        const value = values[j]
        const previousValue = facetedUniqueValues.get(value)
        facetedUniqueValues.set(value, previousValue === undefined ? 1 : previousValue + 1)
      }
    }
  }

  return facetedUniqueValues
}
