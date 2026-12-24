// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/cell-selection/cellSelectionFeature.ts @ 9.3.1.
import {
  assignPrototypeAPIs,
  assignTableAPIs,
  callMemoOrStaticFn,
  makeStateUpdater,
} from '../../utils.ts'
import {
  cell_getCanSelect,
  cell_getIsFocused,
  cell_getIsSelected,
  cell_getSelectionEdges,
  cell_getSelectionExtendHandler,
  cell_getSelectionStartHandler,
  cell_getTabIndex,
  getDefaultCellSelectionState,
  table_autoResetCellSelection,
  table_extendCellSelection,
  table_getCellSelectionBounds,
  table_getCellSelectionColumnIds,
  table_getCellSelectionColumnIndexes,
  table_getCellSelectionMergeBounds,
  table_getCellSelectionRowIds,
  table_getFocusedCell,
  table_getSelectedCellCount,
  table_getSelectedCellIds,
  table_getSelectedCellRangesData,
  table_moveCellSelection,
  table_resetCellSelection,
  table_selectAllCells,
  table_selectCellRange,
  table_setCellSelection,
  table_setFocusedCell,
} from './cellSelectionFeature.utils.ts'
import type { APIObject } from '../../utils.ts'
import type { RowData } from '../../types/type-utils.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { TableFeature, TableFeatures } from '../../types/TableFeatures.ts'

// Lattice: the table APIs in three parts. The memos read these through the table.
const columnIndexesOf = <TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
) => callMemoOrStaticFn(table, 'getCellSelectionColumnIndexes', table_getCellSelectionColumnIndexes)
const mergeBoundsOf = <TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
) => callMemoOrStaticFn(table, 'getCellSelectionMergeBounds', table_getCellSelectionMergeBounds)
const boundsOf = <TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
) => callMemoOrStaticFn(table, 'getCellSelectionBounds', table_getCellSelectionBounds)

/** The state of the selection. */
function selectionAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_setCellSelection: {
      fn: updater => table_setCellSelection(table, updater),
    },
    table_resetCellSelection: {
      fn: defaultState => table_resetCellSelection(table, defaultState),
    },
    table_autoResetCellSelection: {
      fn: () => table_autoResetCellSelection(table),
    },
    table_getFocusedCell: {
      fn: () => table_getFocusedCell(table),
    },
  }
}

/** The commands that move and extend the selection. */
function commandAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_selectCellRange: {
      fn: (range, opts) => table_selectCellRange(table, range, opts),
    },
    table_selectAllCells: {
      fn: () => table_selectAllCells(table),
    },
    table_setFocusedCell: {
      fn: (rowId, columnId) => table_setFocusedCell(table, rowId, columnId),
    },
    table_moveCellSelection: {
      fn: direction => table_moveCellSelection(table, direction),
    },
    table_extendCellSelection: {
      fn: direction => table_extendCellSelection(table, direction),
    },
  }
}

/** The selection as rectangles of row and column indexes. */
function geometryAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_getCellSelectionColumnIndexes: {
      fn: () => table_getCellSelectionColumnIndexes(table),
      // Mirrors columnVisibilityFeature's own deps rather than calling
      // getVisibleLeafColumns() here, so the map stays memoized even when
      // that feature is absent and its static rebuilds on every call.
      // columnPinning is added because cells render in pinned order.
      memoDeps: () => [
        table.atoms.columnVisibility?.get(),
        table.atoms.columnOrder?.get(),
        table.atoms.columnPinning?.get(),
        table.atoms.grouping?.get(),
        table.options.columns,
        table.options.groupedColumnMode,
      ],
    },
    table_getCellSelectionMergeBounds: {
      fn: () => table_getCellSelectionMergeBounds(table),
      // The first dep probes the API `cellSpanningFeature` installs; when
      // that feature is absent the dep is undefined and the memo settles on
      // the empty result once.
      memoDeps: () => [
        (table as unknown as { getCellSpanIndex?: () => unknown }).getCellSpanIndex?.(),
        table.getRowsInDisplayOrder(),
        columnIndexesOf(table),
      ],
    },
    table_getCellSelectionBounds: {
      fn: () => table_getCellSelectionBounds(table),
      memoDeps: () => [
        table.atoms.cellSelection?.get(),
        table.getRowsInDisplayOrder(),
        columnIndexesOf(table),
        mergeBoundsOf(table),
      ],
    },
  }
}

/** What is in the selection. */
function selectedDataAPIs<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): APIObject {
  return {
    table_getSelectedCellIds: {
      fn: () => table_getSelectedCellIds(table),
      memoDeps: () => [
        boundsOf(table),
        mergeBoundsOf(table),
        table.getRowsInDisplayOrder(),
        table.options.enableCellSelection,
      ],
    },
    table_getSelectedCellRangesData: {
      fn: () => table_getSelectedCellRangesData(table),
      memoDeps: () => [
        boundsOf(table),
        table.getRowsInDisplayOrder(),
        table.options.enableCellSelection,
      ],
    },
    table_getSelectedCellCount: {
      fn: () => table_getSelectedCellCount(table),
      memoDeps: () => [
        boundsOf(table),
        mergeBoundsOf(table),
        table.getRowsInDisplayOrder(),
        table.options.enableCellSelection,
      ],
    },
    table_getCellSelectionRowIds: {
      fn: () => table_getCellSelectionRowIds(table),
      memoDeps: () => [boundsOf(table), table.getRowsInDisplayOrder()],
    },
    table_getCellSelectionColumnIds: {
      fn: () => table_getCellSelectionColumnIds(table),
      memoDeps: () => [boundsOf(table)],
    },
  }
}

/**
 * Feature that adds spreadsheet-style cell range selection state and APIs.
 */
export const cellSelectionFeature: TableFeature = {
  initTableInstanceData: table => {
    table._isSelectingCells = false
  },

  resetTableInstanceData: table => {
    table._isSelectingCells = false
  },

  getInitialState: initialState => {
    return {
      cellSelection: getDefaultCellSelectionState(),
      ...initialState,
    }
  },

  getDefaultTableOptions: table => {
    return {
      onCellSelectionChange: makeStateUpdater('cellSelection', table),
      autoResetCellSelection: true,
      enableCellSelection: true,
      enableCellRangeSelection: true,
      enableMultiCellRangeSelection: true,
      enableCellSelectionDrag: true,
      isCellRangeSelectionEvent: event => {
        const rangeEvent = event as {
          shiftKey?: boolean
          nativeEvent?: { shiftKey?: boolean }
        }
        return Boolean(rangeEvent.shiftKey || rangeEvent.nativeEvent?.shiftKey)
      },
      isMultiCellRangeSelectionEvent: event => {
        const multiEvent = event as {
          ctrlKey?: boolean
          metaKey?: boolean
          nativeEvent?: { ctrlKey?: boolean; metaKey?: boolean }
        }
        return Boolean(
          multiEvent.ctrlKey ||
          multiEvent.metaKey ||
          multiEvent.nativeEvent?.ctrlKey ||
          multiEvent.nativeEvent?.metaKey,
        )
      },
    }
  },

  assignCellPrototype: (prototype, table) => {
    // None of these are memoized on purpose. A per-cell memo would allocate a
    // closure and dependency array for every cell in the table, costing more
    // than the few integer comparisons each read performs against the
    // table-level bounds cache.
    assignPrototypeAPIs('cellSelectionFeature', prototype, table, {
      cell_getCanSelect: {
        fn: cell => cell_getCanSelect(cell),
      },
      cell_getIsSelected: {
        fn: cell => cell_getIsSelected(cell),
      },
      cell_getIsFocused: {
        fn: cell => cell_getIsFocused(cell),
      },
      cell_getTabIndex: {
        fn: cell => cell_getTabIndex(cell),
      },
      cell_getSelectionEdges: {
        fn: cell => cell_getSelectionEdges(cell),
      },
      cell_getSelectionStartHandler: {
        fn: (cell, contextDocument) => cell_getSelectionStartHandler(cell, contextDocument),
      },
      cell_getSelectionExtendHandler: {
        fn: cell => cell_getSelectionExtendHandler(cell),
      },
    })
  },

  constructTableAPIs: table => {
    assignTableAPIs('cellSelectionFeature', table, {
      ...selectionAPIs(table),
      ...commandAPIs(table),
      ...geometryAPIs(table),
      ...selectedDataAPIs(table),
    })
  },
}
