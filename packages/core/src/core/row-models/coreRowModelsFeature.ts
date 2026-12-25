// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/core/row-models/coreRowModelsFeature.ts @ 9.3.1.
import { assignTableAPIs } from '../../utils.ts'
import {
  table_getCoreRowModel,
  table_getExpandedRowModel,
  table_getFilteredRowModel,
  table_getGroupedRowModel,
  table_getPaginatedRowModel,
  table_getPreExpandedRowModel,
  table_getPreFilteredRowModel,
  table_getPreGroupedRowModel,
  table_getPrePaginatedRowModel,
  table_getPreSortedRowModel,
  table_getRowModel,
  table_getSortedRowModel,
} from './coreRowModelsFeature.utils.ts'
import type { APIObject } from '../../utils.ts'
import type { TableFeature, TableFeatures } from '../../types/TableFeatures.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { RowData } from '../../types/type-utils.ts'

/** The row models from the data to the groups. */
function sourceRowModelAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_getCoreRowModel: {
      fn: () => table_getCoreRowModel(table),
    },
    table_getPreFilteredRowModel: {
      fn: () => table_getPreFilteredRowModel(table),
    },
    table_getFilteredRowModel: {
      fn: () => table_getFilteredRowModel(table),
    },
    table_getPreGroupedRowModel: {
      fn: () => table_getPreGroupedRowModel(table),
    },
    table_getGroupedRowModel: {
      fn: () => table_getGroupedRowModel(table),
    },
  }
}

/** The row models from the sort to the page. */
function displayRowModelAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_getPreSortedRowModel: {
      fn: () => table_getPreSortedRowModel(table),
    },
    table_getSortedRowModel: {
      fn: () => table_getSortedRowModel(table),
    },
    table_getPreExpandedRowModel: {
      fn: () => table_getPreExpandedRowModel(table),
    },
    table_getExpandedRowModel: {
      fn: () => table_getExpandedRowModel(table),
    },
    table_getPrePaginatedRowModel: {
      fn: () => table_getPrePaginatedRowModel(table),
    },
    table_getPaginatedRowModel: {
      fn: () => table_getPaginatedRowModel(table),
    },
    table_getRowModel: {
      fn: () => table_getRowModel(table),
    },
  }
}

/**
 * Core feature that wires table row-model accessors and row-model caches.
 */
export const coreRowModelsFeature: TableFeature = {
  constructTableAPIs: table => {
    assignTableAPIs('coreRowModelsFeature', table, {
      ...sourceRowModelAPIs(table),
      ...displayRowModelAPIs(table),
    })
  },
}
