// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/row-pagination/createPaginatedRowModel.ts @ 9.3.1.
import { tableMemo } from '../../utils.ts'
import { expandRowModel } from '../../core/featureStubs.ts'
import { getDefaultPaginationState } from './rowPaginationFeature.utils.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { RowModel } from '../../core/row-models/coreRowModelsFeature.types.ts'
import type { Table, Table_Internal } from '../../types/Table.ts'
import type { Row } from '../../types/Row.ts'
import type { RowData } from '../../types/type-utils.ts'

/**
 * Creates a memoized paginated row model factory.
 *
 * The factory reads the relevant table state atoms and options, then returns a row model function used by the table row-model pipeline.
 */
export function createPaginatedRowModel<
  TFeatures extends TableFeatures,
  TData extends RowData = RowData,
>(): (table: Table<TFeatures, TData>) => () => RowModel<TFeatures, TData> {
  return _table => {
    const table = _table as unknown as Table_Internal<TFeatures, TData>
    return tableMemo({
      feature: 'rowPaginationFeature',
      table,
      fnName: 'table.getPaginatedRowModel',
      memoDeps: () => [
        table.getPrePaginatedRowModel(),
        table.atoms.pagination?.get(),
        !table.options.paginateExpandedRows ? table.atoms.expanded?.get() : undefined,
      ],
      fn: () => _createPaginatedRowModel(table),
    })
  }
}

function collectFlatRows<TFeatures extends TableFeatures, TData extends RowData>(
  rows: Array<Row<TFeatures, TData>>,
): Array<Row<TFeatures, TData>> {
  const flatRows: Array<Row<TFeatures, TData>> = []

  // The page rows can contain expanded sub-rows inline alongside their
  // parents, so track seen ids to keep each row unique in flatRows.
  const seenFlatRows = new Set<string>()

  const handleRow = (row: Row<TFeatures, TData>) => {
    if (seenFlatRows.has(row.id)) return
    seenFlatRows.add(row.id)
    flatRows.push(row)
    if (row.subRows.length) {
      row.subRows.forEach(handleRow)
    }
  }

  rows.forEach(handleRow)

  return flatRows
}

function _createPaginatedRowModel<TFeatures extends TableFeatures, TData extends RowData = RowData>(
  table: Table_Internal<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  const prePaginatedRowModel = table.getPrePaginatedRowModel()
  const pagination = table.atoms.pagination?.get()

  if (!prePaginatedRowModel.rows.length) {
    return prePaginatedRowModel
  }

  const { pageSize, pageIndex } = pagination ?? getDefaultPaginationState()
  const { rows, flatRows, rowsById } = prePaginatedRowModel
  let paginatedRows = rows

  if (pageSize !== Infinity || pageIndex !== 0) {
    const pageStart = pageSize * pageIndex
    const pageEnd = pageStart + pageSize

    paginatedRows = rows.slice(pageStart, pageEnd)
  }

  let paginatedRowModel: RowModel<TFeatures, TData>

  if (!table.options.paginateExpandedRows) {
    paginatedRowModel = expandRowModel(table, {
      rows: paginatedRows,
      flatRows,
      rowsById,
    })
  } else {
    paginatedRowModel = {
      rows: paginatedRows,
      flatRows,
      rowsById,
    }
  }

  paginatedRowModel.flatRows = collectFlatRows(paginatedRowModel.rows)

  return paginatedRowModel
}
