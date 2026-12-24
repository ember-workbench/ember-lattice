// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/row-pagination/rowPaginationFeature.ts @ 9.3.1.
import { assignTableAPIs, makeStateUpdater } from '../../utils.ts'
import {
  getDefaultPaginationState,
  table_autoResetPageIndex,
  table_firstPage,
  table_getCanLastPage,
  table_getCanNextPage,
  table_getCanPreviousPage,
  table_getPageCount,
  table_getPageOptions,
  table_getRowCount,
  table_lastPage,
  table_nextPage,
  table_previousPage,
  table_resetPageIndex,
  table_resetPageSize,
  table_resetPagination,
  table_setPageIndex,
  table_setPageSize,
  table_setPagination,
} from './rowPaginationFeature.utils.ts'
import type { APIObject } from '../../utils.ts'
import type { TableFeature, TableFeatures } from '../../types/TableFeatures.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { RowData } from '../../types/type-utils.ts'

/** The state of the pagination. */
function stateAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_autoResetPageIndex: {
      fn: () => table_autoResetPageIndex(table),
    },
    table_setPagination: {
      fn: updater => table_setPagination(table, updater),
    },
    table_resetPagination: {
      fn: defaultState => table_resetPagination(table, defaultState),
    },
    table_setPageIndex: {
      fn: updater => table_setPageIndex(table, updater),
    },
    table_resetPageIndex: {
      fn: defaultState => table_resetPageIndex(table, defaultState),
    },
    table_setPageSize: {
      fn: updater => table_setPageSize(table, updater),
    },
    table_getPageCount: {
      fn: () => table_getPageCount(table),
    },
    table_resetPageSize: {
      fn: defaultState => table_resetPageSize(table, defaultState),
    },
    table_getPageOptions: {
      fn: () => table_getPageOptions(table),
    },
  }
}

/** The moves between the pages, and the limits of the moves. */
function navigationAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_getCanPreviousPage: {
      fn: () => table_getCanPreviousPage(table),
    },
    table_getCanNextPage: {
      fn: () => table_getCanNextPage(table),
    },
    table_getCanLastPage: {
      fn: () => table_getCanLastPage(table),
    },
    table_previousPage: {
      fn: () => table_previousPage(table),
    },
    table_nextPage: {
      fn: () => table_nextPage(table),
    },
    table_firstPage: {
      fn: () => table_firstPage(table),
    },
    table_lastPage: {
      fn: () => table_lastPage(table),
    },
    table_getRowCount: {
      fn: () => table_getRowCount(table),
    },
  }
}

/**
 * Feature that adds pagination state and table APIs for page navigation.
 */
export const rowPaginationFeature: TableFeature = {
  getInitialState: initialState => {
    return {
      ...initialState,
      pagination: {
        ...getDefaultPaginationState(),
        ...initialState.pagination,
      },
    }
  },

  getDefaultTableOptions: table => {
    return {
      onPaginationChange: makeStateUpdater('pagination', table),
    }
  },

  constructTableAPIs: table => {
    assignTableAPIs('rowPaginationFeature', table, {
      ...stateAPIs(table),
      ...navigationAPIs(table),
    })
  },
}
