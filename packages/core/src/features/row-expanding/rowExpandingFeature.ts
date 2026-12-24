// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/row-expanding/rowExpandingFeature.ts @ 9.3.1.
import { assignPrototypeAPIs, assignTableAPIs, makeStateUpdater } from '../../utils.ts'
import {
  getDefaultExpandedState,
  row_getCanExpand,
  row_getIsAllParentsExpanded,
  row_getIsExpanded,
  row_getToggleExpandedHandler,
  row_toggleExpanded,
  table_autoResetExpanded,
  table_getCanSomeRowsExpand,
  table_getExpandedDepth,
  table_getIsAllRowsExpanded,
  table_getIsSomeRowsExpanded,
  table_getToggleAllRowsExpandedHandler,
  table_resetExpanded,
  table_setExpanded,
  table_toggleAllRowsExpanded,
} from './rowExpandingFeature.utils.ts'
import { expandRows } from './createExpandedRowModel.ts'
import type { APIObject } from '../../utils.ts'
import type { TableFeature, TableFeatures } from '../../types/TableFeatures.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { RowData } from '../../types/type-utils.ts'

/** The commands that change the state. */
function commandAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_autoResetExpanded: {
      fn: () => table_autoResetExpanded(table),
    },
    table_setExpanded: {
      fn: updater => table_setExpanded(table, updater),
    },
    table_toggleAllRowsExpanded: {
      fn: expanded => table_toggleAllRowsExpanded(table, expanded),
    },
    table_resetExpanded: {
      fn: defaultState => table_resetExpanded(table, defaultState),
    },
  }
}

/** What an "expand all" control shows, and the internal row expansion. */
function expandAllAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_getCanSomeRowsExpand: {
      fn: () => table_getCanSomeRowsExpand(table),
    },
    table_getToggleAllRowsExpandedHandler: {
      fn: () => table_getToggleAllRowsExpandedHandler(table),
    },
    table_getIsSomeRowsExpanded: {
      fn: () => table_getIsSomeRowsExpanded(table),
    },
    table_getIsAllRowsExpanded: {
      fn: () => table_getIsAllRowsExpanded(table),
    },
    table_getExpandedDepth: {
      fn: () => table_getExpandedDepth(table),
    },
    // Internal: row display order and the paginated row model expand rows
    // through this
    table__expandRows: {
      fn: expandRows,
    },
  }
}

/**
 * Feature that adds row expansion state and APIs for expandable row trees.
 */
export const rowExpandingFeature: TableFeature = {
  getInitialState: initialState => {
    return {
      expanded: getDefaultExpandedState(),
      ...initialState,
    }
  },

  getDefaultTableOptions: table => {
    return {
      onExpandedChange: makeStateUpdater('expanded', table),
      paginateExpandedRows: true,
    }
  },

  assignRowPrototype: (prototype, table) => {
    assignPrototypeAPIs('rowExpandingFeature', prototype, table, {
      row_toggleExpanded: {
        fn: (row, expanded) => row_toggleExpanded(row, expanded),
      },
      row_getIsExpanded: {
        fn: row => row_getIsExpanded(row),
      },
      row_getCanExpand: {
        fn: row => row_getCanExpand(row),
      },
      row_getIsAllParentsExpanded: {
        fn: row => row_getIsAllParentsExpanded(row),
      },
      row_getToggleExpandedHandler: {
        fn: row => row_getToggleExpandedHandler(row),
      },
    })
  },

  constructTableAPIs: table => {
    assignTableAPIs('rowExpandingFeature', table, {
      ...commandAPIs(table),
      ...expandAllAPIs(table),
    })
  },
}
