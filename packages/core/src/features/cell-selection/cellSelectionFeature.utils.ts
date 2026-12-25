// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/features/cell-selection/cellSelectionFeature.utils.ts @ 9.3.1.
import { callMemoOrStaticFn, cloneState, makeObjectMap, setStateSlice } from '../../utils.ts'
import { getVisibleLeafColumns, orderByColumnPinning } from '../../core/featureStubs.ts'
import {
  applyCellSelectionBoundsOperations,
  expandCellSelectionBounds,
} from './cellSelectionGeometry.ts'
import type { CellSelectionBoundsOperation } from './cellSelectionGeometry.ts'
import type { CellData, RowData, Updater } from '../../types/type-utils.ts'
import type { TableFeatures } from '../../types/TableFeatures.ts'
import type { Table_Internal } from '../../types/Table.ts'
import type { Row } from '../../types/Row.ts'
import type { Cell } from '../../types/Cell.ts'
import type { Column } from '../../types/Column.ts'
import type {
  CellSelectionBounds,
  CellSelectionDirection,
  CellSelectionEdges,
  CellSelectionRange,
  CellSelectionState,
  ColumnDef_CellSelection,
  SelectCellRangeOptions,
  TableOptions_CellSelection,
} from './cellSelectionFeature.types.ts'

// State APIs

/**
 * Creates the default cell selection state.
 *
 * The feature default is an empty selection. Reset APIs use this value when
 * `defaultState` is `true`.
 *
 * @example
 * ```ts
 * const selection = getDefaultCellSelectionState()
 * ```
 */
export function getDefaultCellSelectionState(): CellSelectionState {
  return []
}

/**
 * Routes a cell selection updater through the table's selection change handler.
 *
 * @example
 * ```ts
 * table_setCellSelection(table, (old) => old.slice(0, -1))
 * ```
 */
export function table_setCellSelection<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  updater: Updater<CellSelectionState>,
) {
  // Unguarded: selection updates are pointer-driven and ranges can be large.
  // Keep the hot path direct; the auto-reset path guards in reset below.
  table.options.onCellSelectionChange?.(updater)
}

/**
 * Resets `cellSelection` to the configured initial state or feature default.
 *
 * With no argument, the reset clones `table.initialState.cellSelection` when it
 * exists. Passing `true` ignores initial state and resets to an empty selection.
 *
 * @example
 * ```ts
 * table_resetCellSelection(table, true)
 * ```
 */
export function table_resetCellSelection<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  defaultState?: boolean,
) {
  setStateSlice(
    table,
    'cellSelection',
    defaultState
      ? getDefaultCellSelectionState()
      : (cloneState(table.initialState.cellSelection) ?? getDefaultCellSelectionState()),
  )
}

/**
 * Schedules a cell selection reset after `data` changes.
 *
 * Ranges are stored as row and column ids, so without this a data swap would
 * leave a selection pointing at rows that no longer exist, or silently
 * re-select cells whenever new data reuses ids. The reset runs when
 * `autoResetAll` or `autoResetCellSelection` allows it, defaulting to on.
 *
 * Resetting to `initialState.cellSelection` rather than to empty means the
 * first row-model computation is a no-op, matching `table_autoResetExpanded`.
 *
 * @example
 * ```ts
 * table_autoResetCellSelection(table)
 * ```
 */
export function table_autoResetCellSelection<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>) {
  // skip entirely when the feature is not registered
  if (!table.atoms.cellSelection) return

  if (table.options.autoResetAll ?? table.options.autoResetCellSelection ?? true) {
    table._reactivity.schedule(() => table_resetCellSelection(table))
  }
}

// Index caches

/**
 * Returns the visible leaf columns in the order their cells actually render.
 *
 * This is deliberately not `getVisibleLeafColumns()`, which is
 * visibility-filtered but *not* pinning-reordered, and not `column_getIndex()`,
 * which indexes that same unpinned list. Cells render start-pinned first, then
 * center, then end (see `row_getVisibleCells`), so indexing a selection in the
 * unpinned order would make a dragged rectangle contiguous in index space but
 * visually scattered the moment a column is pinned.
 *
 * The pinning read is inlined rather than delegated to the column pinning
 * utils so this stays correct when that feature is absent, and so the ordering
 * provably matches `row_getVisibleCells`.
 */
function getDisplayOrderedColumns<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): ReadonlyArray<Column<TFeatures, TData, unknown>> {
  return orderByColumnPinning(table, getVisibleLeafColumns(table), column => column.id)
}

/**
 * Builds a column id to render-order index map.
 *
 * Registered by this feature so the lookup stays memoized even when
 * `columnOrderingFeature` is absent, since that feature's `getColumnIndexes`
 * static rebuilds all four maps on every call, which would make per-cell reads
 * O(columns).
 *
 * @example
 * ```ts
 * const index = table_getCellSelectionColumnIndexes(table)[columnId]
 * ```
 */
export function table_getCellSelectionColumnIndexes<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): Record<string, number> {
  const columns = getDisplayOrderedColumns(table)
  const indexes = makeObjectMap<number>()
  for (let i = 0; i < columns.length; i++) {
    indexes[columns[i]!.id] = i
  }
  return indexes
}

const EMPTY_MERGE_BOUNDS: Array<CellSelectionBounds> = []

/**
 * The shape of `cellSpanningFeature`'s span index that selection reads.
 *
 * Declared structurally rather than imported so cell selection never depends
 * on the cell spanning module: the probe below only ever calls the API that
 * `cellSpanningFeature` installs on the table, and resolves to nothing when
 * that feature is not registered.
 */
interface ProbedCellSpanIndex<TFeatures extends TableFeatures, TData extends RowData> {
  colSpans: Array<Int32Array | undefined>
  columnIndexes: Record<string, number>
  rowSpans: Record<string, Int32Array>
  rows: ReadonlyArray<Row<TFeatures, TData>>
}

function probeCellSpanIndex<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): ProbedCellSpanIndex<TFeatures, TData> | undefined {
  return (
    table as Table_Internal<TFeatures, TData> & {
      getCellSpanIndex?: () => ProbedCellSpanIndex<TFeatures, TData>
    }
  ).getCellSpanIndex?.()
}

// Lattice: the parts of `table_getCellSelectionMergeBounds`.

/**
 * Vertical runs, each widened by any column span on its anchor so a
 * row-and-column merge maps to one rectangle.
 */
function getRowRunBounds<TFeatures extends TableFeatures, TData extends RowData>(
  {
    rowSpans,
    colSpans,
    rows,
    columnIndexes: spanColumnIndexes,
  }: ProbedCellSpanIndex<TFeatures, TData>,
  columnIndexes: Record<string, number>,
): Array<CellSelectionBounds> {
  const merges: Array<CellSelectionBounds> = []
  for (const columnId in rowSpans) {
    const columnIndex = columnIndexes[columnId]
    if (columnIndex === undefined) continue

    const spans = rowSpans[columnId]!
    // Without an index, the read below gives no span.
    const spanColumnIndex = spanColumnIndexes[columnId]!

    for (let r = 0; r < spans.length; r++) {
      const span = spans[r]!
      if (span <= 1) continue

      const runRows = getRunRows(rows, r, span)
      if (!runRows) continue

      const colSpan = Math.max(colSpans[r]?.[spanColumnIndex] ?? 1, 1)
      merges.push({
        ...runRows,
        minColumnIndex: columnIndex,
        maxColumnIndex: columnIndex + colSpan - 1,
      })
    }
  }
  return merges
}

/** The display indexes of a run of rows, or undefined when they are not one block. */
function getRunRows(
  rows: ReadonlyArray<{ getDisplayIndex: () => number }>,
  r: number,
  span: number,
): Pick<CellSelectionBounds, 'minRowIndex' | 'maxRowIndex'> | undefined {
  const startRow = rows[r]!.getDisplayIndex()
  const endRow = rows[r + span - 1]!.getDisplayIndex()
  return startRow < 0 || endRow - startRow !== span - 1
    ? undefined
    : { minRowIndex: startRow, maxRowIndex: endRow }
}

/** Horizontal-only spans on rows whose anchor has no vertical run. */
function getColumnRunBounds<TFeatures extends TableFeatures, TData extends RowData>(
  {
    rowSpans,
    colSpans,
    rows,
    columnIndexes: spanColumnIndexes,
  }: ProbedCellSpanIndex<TFeatures, TData>,
  columnIndexes: Record<string, number>,
): Array<CellSelectionBounds> {
  const merges: Array<CellSelectionBounds> = []
  if (!colSpans.length) return merges

  const columnIds: Array<string> = []
  for (const columnId in spanColumnIndexes) columnIds[spanColumnIndexes[columnId]!] = columnId

  for (let r = 0; r < colSpans.length; r++) {
    const rowColSpans = colSpans[r]
    if (!rowColSpans) continue

    const displayRow = rows[r]?.getDisplayIndex() ?? -1
    if (displayRow < 0) continue

    rowColSpans.forEach((span, c) => {
      const columnId = columnIds[c]
      const columnIndex = columnId === undefined ? undefined : columnIndexes[columnId]
      if (span <= 1 || columnIndex === undefined) return
      // Vertical runs already emitted this anchor as a full rectangle, and
      // their covered rows sit inside it.
      if ((rowSpans[columnId!]?.[r] ?? 1) !== 1) return

      merges.push({
        minRowIndex: displayRow,
        maxRowIndex: displayRow,
        minColumnIndex: columnIndex,
        maxColumnIndex: columnIndex + span - 1,
      })
    })
  }
  return merges
}

/**
 * Resolves the merged-cell rectangles of the rendered rows into selection's
 * own index space.
 *
 * The span index positions rows by their paginated render order while
 * selection positions them by pre-paginated display order, so each merge is
 * mapped through `row.getDisplayIndex()`. A merge whose rows do not map to a
 * contiguous display range is skipped defensively; it then behaves like
 * unmerged cells instead of corrupting the geometry.
 *
 * Returns an empty array when `cellSpanningFeature` is not registered, which
 * keeps every selection code path identical to the span-unaware behavior.
 *
 * @example
 * ```ts
 * const merges = table_getCellSelectionMergeBounds(table)
 * ```
 */
export function table_getCellSelectionMergeBounds<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): Array<CellSelectionBounds> {
  const spanIndex = probeCellSpanIndex(table)

  if (!spanIndex) return EMPTY_MERGE_BOUNDS

  const columnIndexes = callMemoOrStaticFn(
    table,
    'getCellSelectionColumnIndexes',
    table_getCellSelectionColumnIndexes,
  )
  return [
    ...getRowRunBounds(spanIndex, columnIndexes),
    ...getColumnRunBounds(spanIndex, columnIndexes),
  ]
}

function findMergeBoundsAt(
  merges: ReadonlyArray<CellSelectionBounds>,
  rowIndex: number,
  columnIndex: number,
): CellSelectionBounds | undefined {
  for (let i = 0; i < merges.length; i++) {
    const merge = merges[i]!
    if (
      rowIndex >= merge.minRowIndex &&
      rowIndex <= merge.maxRowIndex &&
      columnIndex >= merge.minColumnIndex &&
      columnIndex <= merge.maxColumnIndex
    ) {
      return merge
    }
  }
  return undefined
}

/**
 * Resolves a row id to its display-order index, or `-1` when it no longer
 * identifies a row in the current order.
 *
 * Callers must have already called `table.getRowsInDisplayOrder()`, which is
 * what populates the display index cache each row reads.
 */
function resolveRowIndex<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  rows: ReadonlyArray<Row<TFeatures, TData>>,
  rowId: string,
): number {
  const row =
    table.getPrePaginatedRowModel().rowsById[rowId] ?? table.getCoreRowModel().rowsById[rowId]

  if (!row) return -1

  const index = row.getDisplayIndex()

  if (index < 0 || index >= rows.length || rows[index]?.id !== rowId) {
    return -1
  }

  return index
}

/**
 * Resolves ordered range operations into disjoint, positive display-order
 * index rectangles.
 *
 * This is the single cache every per-cell read goes through, so index lookups
 * happen once per invalidation rather than once per cell. A range whose corners
 * no longer resolve, for example because its anchor row was filtered out, is
 * omitted rather than clamped, so it contributes nothing while remaining in
 * state and returns intact when the filter clears.
 *
 * @example
 * ```ts
 * const bounds = table_getCellSelectionBounds(table)
 * ```
 */
export function table_getCellSelectionBounds<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): Array<CellSelectionBounds> {
  const ranges = table.atoms.cellSelection?.get()

  if (!ranges?.length) return []

  const rows = table.getRowsInDisplayOrder()
  const columnIndexes = callMemoOrStaticFn(
    table,
    'getCellSelectionColumnIndexes',
    table_getCellSelectionColumnIndexes,
  )

  const operations = ranges.flatMap(range => {
    const rowIndexes = [
      resolveRowIndex(table, rows, range.anchorRowId),
      resolveRowIndex(table, rows, range.focusRowId),
    ]
    const cornerColumns = [
      columnIndexes[range.anchorColumnId] ?? -1,
      columnIndexes[range.focusColumnId] ?? -1,
    ]
    const operation: CellSelectionBoundsOperation = {
      minRowIndex: Math.min(...rowIndexes),
      maxRowIndex: Math.max(...rowIndexes),
      minColumnIndex: Math.min(...cornerColumns),
      maxColumnIndex: Math.max(...cornerColumns),
      operation: range.operation ?? 'include',
    }
    return operation.minRowIndex < 0 || operation.minColumnIndex < 0 ? [] : [operation]
  })

  // Merged cells are all-or-nothing: every operation's rectangle, include and
  // exclude alike, grows to enclose the merges it touches before the algebra
  // runs. Expanding here rather than at write time keeps the stored corners
  // stable while sorting, paging, or toggling spanning changes the merges.
  const merges = callMemoOrStaticFn(
    table,
    'getCellSelectionMergeBounds',
    table_getCellSelectionMergeBounds,
  )

  return applyCellSelectionBoundsOperations(
    merges.length
      ? operations.map(operation => ({
          ...expandCellSelectionBounds(operation, merges),
          operation: operation.operation,
        }))
      : operations,
  )
}

/**
 * Tests whether an index pair falls inside any resolved rectangle.
 */
function isWithinBounds(
  bounds: ReadonlyArray<CellSelectionBounds>,
  rowIndex: number,
  columnIndex: number,
): boolean {
  for (let i = 0; i < bounds.length; i++) {
    const bound = bounds[i]!
    if (
      rowIndex >= bound.minRowIndex &&
      rowIndex <= bound.maxRowIndex &&
      columnIndex >= bound.minColumnIndex &&
      columnIndex <= bound.maxColumnIndex
    ) {
      return true
    }
  }
  return false
}

// Cell APIs

/**
 * Checks whether this cell can currently be selected.
 *
 * A column def opting out with `enableCellSelection: false` wins over the table
 * option, matching how the other per-column enable flags resolve.
 *
 * @example
 * ```ts
 * const canSelect = cell_getCanSelect(cell)
 * ```
 */
export function cell_getCanSelect<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(cell: Cell<TFeatures, TData, TValue>): boolean {
  const columnDef = cell.column.columnDef as Partial<ColumnDef_CellSelection>

  if (columnDef.enableCellSelection === false) return false

  const enabled = cell.table.options.enableCellSelection

  if (typeof enabled === 'function') return enabled(cell)

  return enabled ?? true
}

/**
 * Resolves a cell to the coordinates every selection read needs.
 *
 * Shared by `getIsSelected` and `getSelectionEdges` so a render pass resolves
 * each cell once. Resolving in both meant every cell paid for the bounds memo,
 * the display index, and the column index map twice over.
 *
 * Returns `null` when the cell cannot participate in a selection at all.
 */
function resolveCellPosition<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(
  cell: Cell<TFeatures, TData, TValue>,
): {
  bounds: ReadonlyArray<CellSelectionBounds>
  columnIndex: number
  rowIndex: number
} | null {
  const table = cell.table
  const bounds = callMemoOrStaticFn(table, 'getCellSelectionBounds', table_getCellSelectionBounds)

  if (!bounds.length) return null
  if (!callMemoOrStaticFn(cell, 'getCanSelect', cell_getCanSelect)) return null

  const rowIndex = cell.row.getDisplayIndex()

  if (rowIndex < 0) return null

  const columnIndex =
    callMemoOrStaticFn(table, 'getCellSelectionColumnIndexes', table_getCellSelectionColumnIndexes)[
      cell.column.id
    ] ?? -1

  if (columnIndex < 0) return null

  return { bounds, rowIndex, columnIndex }
}

/**
 * Checks whether this cell falls inside the final positive selection.
 *
 * Deliberately not memoized. Registering this through `assignPrototypeAPIs`
 * with `memoDeps` would allocate a memo closure and dependency array per cell,
 * which costs more than the handful of integer comparisons it would save.
 *
 * @example
 * ```ts
 * const isSelected = cell_getIsSelected(cell)
 * ```
 */
export function cell_getIsSelected<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(cell: Cell<TFeatures, TData, TValue>): boolean {
  const position = resolveCellPosition(cell)

  if (!position) return false

  return isWithinBounds(position.bounds, position.rowIndex, position.columnIndex)
}

/**
 * Checks whether this cell is the active cell.
 *
 * @example
 * ```ts
 * const isFocused = cell_getIsFocused(cell)
 * ```
 */
export function cell_getIsFocused<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(cell: Cell<TFeatures, TData, TValue>): boolean {
  const ranges = cell.table.atoms.cellSelection?.get()
  const active = ranges?.[ranges.length - 1]

  if (!active) return false

  return active.anchorRowId === cell.row.id && active.anchorColumnId === cell.column.id
}

/**
 * Returns `0` for the focused cell and `-1` otherwise, for roving tabindex.
 *
 * @example
 * ```ts
 * const tabIndex = cell_getTabIndex(cell)
 * ```
 */
export function cell_getTabIndex<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(cell: Cell<TFeatures, TData, TValue>): number {
  return callMemoOrStaticFn(cell, 'getIsFocused', cell_getIsFocused) ? 0 : -1
}

/**
 * Returns which sides of this cell sit on the outer boundary of the selection.
 *
 * A side is an edge when the neighbouring cell in that direction is not itself
 * covered by a range, which is what lets a consumer draw a single outline
 * around an arbitrary union of rectangles.
 *
 * @example
 * ```ts
 * const { top, right, bottom, left } = cell_getSelectionEdges(cell)
 * ```
 */
export function cell_getSelectionEdges<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(cell: Cell<TFeatures, TData, TValue>): CellSelectionEdges {
  const none: CellSelectionEdges = {
    top: false,
    right: false,
    bottom: false,
    left: false,
  }

  const position = resolveCellPosition(cell)

  if (!position) return none

  const { bounds, rowIndex, columnIndex } = position

  if (!isWithinBounds(bounds, rowIndex, columnIndex)) return none

  const merges = callMemoOrStaticFn(
    cell.table,
    'getCellSelectionMergeBounds',
    table_getCellSelectionMergeBounds,
  )
  const merge = merges.length ? findMergeBoundsAt(merges, rowIndex, columnIndex) : undefined

  if (!merge) {
    return {
      top: !isWithinBounds(bounds, rowIndex - 1, columnIndex),
      right: !isWithinBounds(bounds, rowIndex, columnIndex + 1),
      bottom: !isWithinBounds(bounds, rowIndex + 1, columnIndex),
      left: !isWithinBounds(bounds, rowIndex, columnIndex - 1),
    }
  }

  return getMergeEdges(bounds, merge)
}

/**
 * A merged cell renders once but occupies a rectangle, so each side probes
 * the full strip beyond that rectangle. A side is an edge when any strip
 * cell falls outside the selection, since the single rendered border cannot
 * be split into segments.
 */
function getMergeEdges(
  bounds: ReadonlyArray<CellSelectionBounds>,
  merge: CellSelectionBounds,
): CellSelectionEdges {
  const { minRowIndex, maxRowIndex, minColumnIndex, maxColumnIndex } = merge
  return {
    top: isStripOutside(bounds, {
      ...merge,
      maxRowIndex: minRowIndex - 1,
      minRowIndex: minRowIndex - 1,
    }),
    right: isStripOutside(bounds, {
      ...merge,
      minColumnIndex: maxColumnIndex + 1,
      maxColumnIndex: maxColumnIndex + 1,
    }),
    bottom: isStripOutside(bounds, {
      ...merge,
      minRowIndex: maxRowIndex + 1,
      maxRowIndex: maxRowIndex + 1,
    }),
    left: isStripOutside(bounds, {
      ...merge,
      minColumnIndex: minColumnIndex - 1,
      maxColumnIndex: minColumnIndex - 1,
    }),
  }
}

/** True when a cell of the strip is not in the selection. */
function isStripOutside(
  bounds: ReadonlyArray<CellSelectionBounds>,
  strip: CellSelectionBounds,
): boolean {
  for (let r = strip.minRowIndex; r <= strip.maxRowIndex; r++) {
    for (let c = strip.minColumnIndex; c <= strip.maxColumnIndex; c++) {
      if (!isWithinBounds(bounds, r, c)) return true
    }
  }
  return false
}

// Focus APIs

/**
 * Returns the active cell, i.e. the anchor of the most recent operation.
 *
 * Focus is derived rather than stored: in spreadsheet semantics, dragging from
 * A1 to C5 leaves the active cell at A1, so the active range's anchor already
 * is the active cell.
 *
 * @example
 * ```ts
 * const cell = table_getFocusedCell(table)
 * ```
 */
export function table_getFocusedCell<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): Cell<TFeatures, TData> | undefined {
  const ranges = table.atoms.cellSelection?.get()
  const active = ranges?.[ranges.length - 1]

  if (!active) return undefined

  const row =
    table.getPrePaginatedRowModel().rowsById[active.anchorRowId] ??
    table.getCoreRowModel().rowsById[active.anchorRowId]

  return row?.getAllCellsByColumnId()[active.anchorColumnId]
}

/**
 * Collapses the selection to a single cell at the given coordinates.
 *
 * @example
 * ```ts
 * table_setFocusedCell(table, '3', 'firstName')
 * ```
 */
export function table_setFocusedCell<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  rowId: string,
  columnId: string,
) {
  table_selectCellRange(table, {
    anchorRowId: rowId,
    anchorColumnId: columnId,
    focusRowId: rowId,
    focusColumnId: columnId,
  })
}

// Selection writes

// Lattice
interface CellCorner {
  rowId: string
  columnId: string
}

/** shift-extend keeps the active anchor and moves only its focus */
const extendRange = (old: CellSelectionState, { rowId, columnId }: CellCorner) => [
  ...old.slice(0, -1),
  { ...old[old.length - 1]!, focusRowId: rowId, focusColumnId: columnId },
]

/**
 * Selects a rectangle using replace, include, or exclude semantics.
 *
 * @example
 * ```ts
 * table_selectCellRange(table, range, { mode: 'exclude' })
 * ```
 */
export function table_selectCellRange<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  range: CellSelectionRange,
  opts?: SelectCellRangeOptions,
) {
  const mode = opts?.mode ?? (opts?.additive ? 'include' : 'replace')
  const { operation: _operation, ...coordinates } = range
  const nextRange: CellSelectionRange =
    mode === 'exclude' ? { ...coordinates, operation: 'exclude' } : coordinates

  table_setCellSelection(table, old => (mode === 'replace' ? [nextRange] : [...old, nextRange]))
}

const allowsSelection = (column: { columnDef: object }): boolean =>
  (column.columnDef as Partial<ColumnDef_CellSelection>).enableCellSelection !== false

/**
 * Returns the visible leaf columns that permit selection, in display order.
 *
 * A column-level opt-out is enough to exclude a column here; a per-cell
 * predicate is not consulted, since navigation and select-all work in column
 * space rather than cell space.
 */
function getSelectableColumns<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): Array<Column<TFeatures, TData, unknown>> {
  const columns = getDisplayOrderedColumns(table)

  if (table.options.enableCellSelection === false) return []

  return columns.filter(allowsSelection)
}

/**
 * Selects every selectable cell in the table as one range.
 *
 * @example
 * ```ts
 * table_selectAllCells(table)
 * ```
 */
export function table_selectAllCells<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
) {
  const rows = table.getRowsInDisplayOrder()
  const columns = getSelectableColumns(table)

  if (!rows.length || !columns.length) return

  table_selectCellRange(table, {
    anchorRowId: rows[0]!.id,
    anchorColumnId: columns[0]!.id,
    focusRowId: rows[rows.length - 1]!.id,
    focusColumnId: columns[columns.length - 1]!.id,
  })
}

/**
 * Resolves a direction into row and column deltas.
 */
function getDirectionDelta(direction: CellSelectionDirection): {
  rowDelta: number
  columnDelta: number
} {
  switch (direction) {
    case 'up':
      return { rowDelta: -1, columnDelta: 0 }
    case 'down':
      return { rowDelta: 1, columnDelta: 0 }
    case 'left':
      return { rowDelta: 0, columnDelta: -1 }
    default:
      return { rowDelta: 0, columnDelta: 1 }
  }
}

/** Lattice: the merge that a cell is in, or the bounds of the cell alone. */
function getCellBounds(
  merges: ReadonlyArray<CellSelectionBounds>,
  row: number,
  column: number,
): CellSelectionBounds {
  return (
    findMergeBoundsAt(merges, row, column) ?? {
      minRowIndex: row,
      maxRowIndex: row,
      minColumnIndex: column,
      maxColumnIndex: column,
    }
  )
}

/**
 * Steps one cell in a direction from a starting coordinate.
 *
 * Columns that cannot be selected are skipped over rather than landed on, so
 * arrow navigation never parks on an opted-out column. Returns `null` when the
 * step would leave the grid or find no selectable column.
 */
function stepCoordinate<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  rowId: string,
  columnId: string,
  direction: CellSelectionDirection,
): { rowId: string; columnId: string } | null {
  // Navigation is constrained to the final row model. In particular, the
  // pre-pagination display-order model contains rows from every page and
  // would let ArrowDown move focus into a row that is not rendered.
  const rows = table.getRowModel().rows
  const columns = getDisplayOrderedColumns(table)

  const { rowDelta, columnDelta } = getDirectionDelta(direction)
  const rowIndex = rows.findIndex(row => row.id === rowId)
  const columnIndex = columns.findIndex(column => column.id === columnId)

  if (rowIndex < 0 || columnIndex < 0) return null

  // A merged cell is one navigation stop: step from its far edge in the
  // travel direction so a single press crosses the whole merge, and snap any
  // landing inside a merge to the merge's anchor.
  const merges = callMemoOrStaticFn(
    table,
    'getCellSelectionMergeBounds',
    table_getCellSelectionMergeBounds,
  )
  // Lattice: the merges are by display index. On a page after the first, `rowIndex` is not.
  const displayIndex = rows[rowIndex]!.getDisplayIndex()
  const start = getCellBounds(merges, displayIndex, columnIndex)
  const nextRow = rowDelta ? stepRow(rows, rowIndex, start, rowDelta) : rows[rowIndex]
  const nextColumnIndex = columnDelta
    ? stepColumn(table, columns, start, columnDelta)
    : nearestColumn(table, columns, columnIndex)
  if (!nextRow || nextColumnIndex < 0) return null

  return landAt(
    rows,
    columns,
    findMergeBoundsAt(merges, nextRow.getDisplayIndex(), nextColumnIndex) ?? {
      row: nextRow,
      minColumnIndex: nextColumnIndex,
    },
  )
}

/** Lattice: the coordinate of a cell, or of the anchor of the merge that it is in. */
function landAt<TFeatures extends TableFeatures, TData extends RowData>(
  rows: ReadonlyArray<Row<TFeatures, TData>>,
  columns: ReadonlyArray<Column<TFeatures, TData, unknown>>,
  target: CellSelectionBounds | { row: Row<TFeatures, TData>; minColumnIndex: number },
): { rowId: string; columnId: string } | null {
  const row =
    'row' in target
      ? target.row
      : rows.find(candidate => candidate.getDisplayIndex() === target.minRowIndex)
  const column = columns[target.minColumnIndex]
  return row && column ? { rowId: row.id, columnId: column.id } : null
}

/** Lattice: the row after or before a merge, or undefined out of the page. */
function stepRow<TFeatures extends TableFeatures, TData extends RowData>(
  rows: ReadonlyArray<Row<TFeatures, TData>>,
  rowIndex: number,
  start: CellSelectionBounds,
  delta: number,
): Row<TFeatures, TData> | undefined {
  const edge = delta > 0 ? start.maxRowIndex : start.minRowIndex
  const from =
    rows[rowIndex]!.getDisplayIndex() === edge
      ? rowIndex
      : rows.findIndex(row => row.getDisplayIndex() === edge)
  return from < 0 ? undefined : rows[from + delta]
}

function getColumnCheck<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  columns: ReadonlyArray<Column<TFeatures, TData, unknown>>,
) {
  const selectable = new Set(getSelectableColumns(table))
  return (index: number) => columns[index] !== undefined && selectable.has(columns[index])
}

/** Lattice: the index of the next selectable column after or before a merge, or -1. */
function stepColumn<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  columns: ReadonlyArray<Column<TFeatures, TData, unknown>>,
  start: CellSelectionBounds,
  delta: number,
): number {
  const canLand = getColumnCheck(table, columns)
  let index = (delta > 0 ? start.maxColumnIndex : start.minColumnIndex) + delta
  while (columns[index] !== undefined && !canLand(index)) index += delta
  return canLand(index) ? index : -1
}

/**
 * Lattice: the index of the selectable column nearest to `from`, or -1.
 *
 * A programmatically restored anchor may point at a column that has since
 * opted out. Vertical navigation snaps to the closest selectable column, the
 * one before it first.
 */
function nearestColumn<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  columns: ReadonlyArray<Column<TFeatures, TData, unknown>>,
  from: number,
): number {
  const canLand = getColumnCheck(table, columns)
  for (let distance = 0; distance < columns.length; distance++) {
    if (canLand(from - distance)) return from - distance
    if (canLand(from + distance)) return from + distance
  }
  return -1
}

/**
 * Moves the selection one step in a direction, collapsing it to a single cell.
 *
 * With nothing selected, this selects the first selectable cell so keyboard
 * navigation has somewhere to start.
 *
 * @example
 * ```ts
 * table_moveCellSelection(table, 'down')
 * ```
 */
export function table_moveCellSelection<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  direction: CellSelectionDirection,
) {
  const ranges = table.atoms.cellSelection?.get()
  const active = ranges?.[ranges.length - 1]

  if (!active) {
    const rows = table.getRowModel().rows
    const columns = getSelectableColumns(table)

    if (!rows.length || !columns.length) return

    table_setFocusedCell(table, rows[0]!.id, columns[0]!.id)
    return
  }

  const next = stepCoordinate(table, active.anchorRowId, active.anchorColumnId, direction)

  if (!next) return

  table_setFocusedCell(table, next.rowId, next.columnId)
}

/**
 * Extends the active range one step in a direction, keeping its anchor fixed.
 *
 * @example
 * ```ts
 * table_extendCellSelection(table, 'right')
 * ```
 */
export function table_extendCellSelection<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  direction: CellSelectionDirection,
) {
  const ranges = table.atoms.cellSelection?.get()
  const active = ranges?.[ranges.length - 1]

  if (!active) {
    table_moveCellSelection(table, direction)
    return
  }

  const next = stepCoordinate(table, active.focusRowId, active.focusColumnId, direction)

  if (!next) return

  table_setCellSelection(table, old => (old.length ? extendRange(old, next) : old))
}

// Derived selection data

/**
 * Walks each final positive region, invoking a visitor per selectable cell.
 *
 * Every expansion API shares this so the per-cell enable predicate is applied
 * in exactly one place.
 */
function forEachSelectedCell<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  visit: (
    cell: Cell<TFeatures, TData>,
    rangeIndex: number,
    rowOffset: number,
    columnOffset: number,
  ) => void,
  // Skip cells another cell's span covers, so ids and counts match what
  // renders. Ranges data keeps them: covered cells still carry real values,
  // and dropping them would misalign the row-major grid.
  skipCovered = false,
) {
  const bounds = callMemoOrStaticFn(table, 'getCellSelectionBounds', table_getCellSelectionBounds)

  if (!bounds.length) return

  const rows = table.getRowsInDisplayOrder()
  const columns = getDisplayOrderedColumns(table)

  bounds.forEach((bound, rangeIndex) => {
    for (let rowIndex = bound.minRowIndex; rowIndex <= bound.maxRowIndex; rowIndex++) {
      const cellsByColumnId = rows[rowIndex]?.getAllCellsByColumnId()
      if (!cellsByColumnId) continue

      for (let c = bound.minColumnIndex; c <= bound.maxColumnIndex; c++) {
        const column = columns[c]
        const cell = column && cellsByColumnId[column.id]
        if (!cell || !isVisitable(cell, skipCovered)) continue
        visit(cell, rangeIndex, rowIndex - bound.minRowIndex, c - bound.minColumnIndex)
      }
    }
  })
}

function isVisitable<TFeatures extends TableFeatures, TData extends RowData>(
  cell: Cell<TFeatures, TData> & { getIsCovered?: () => boolean },
  skipCovered: boolean,
): boolean {
  if (!callMemoOrStaticFn(cell, 'getCanSelect', cell_getCanSelect)) return false
  return !(skipCovered && cell.getIsCovered?.())
}

/**
 * Returns the ids of all selected cells, in row-major order.
 *
 * Cells covered by overlapping ranges are returned once, at their first
 * occurrence.
 *
 * @example
 * ```ts
 * const ids = table_getSelectedCellIds(table)
 * ```
 */
export function table_getSelectedCellIds<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): Array<string> {
  const ids: Array<string> = []
  const seen = new Set<string>()

  forEachSelectedCell(
    table,
    cell => {
      if (seen.has(cell.id)) return
      seen.add(cell.id)
      ids.push(cell.id)
    },
    true,
  )

  return ids
}

/**
 * Returns each final positive region's values as a row-major grid.
 *
 * This is the raw material for clipboard export. Serializing it to text is left
 * to userland, since the delimiter, the null representation, and whether values
 * containing delimiters get quoted are all application decisions.
 *
 * @example
 * ```ts
 * const [firstRange] = table_getSelectedCellRangesData(table)
 * ```
 */
export function table_getSelectedCellRangesData<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): Array<Array<Array<unknown>>> {
  const grids: Array<Array<Array<unknown>>> = []

  forEachSelectedCell(table, (cell, rangeIndex, rowOffset) => {
    const grid = (grids[rangeIndex] ??= [])
    const row = (grid[rowOffset] ??= [])
    row.push(cell.getValue())
  })

  return grids
}

/**
 * Returns the number of selected cells.
 *
 * Uses rectangle arithmetic over the normalized, disjoint positive regions.
 * A per-cell `enableCellSelection` predicate requires enumeration.
 *
 * @example
 * ```ts
 * const count = table_getSelectedCellCount(table)
 * ```
 */
export function table_getSelectedCellCount<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): number {
  if (table.options.enableCellSelection === false) return 0

  const bounds = callMemoOrStaticFn(table, 'getCellSelectionBounds', table_getCellSelectionBounds)

  if (!bounds.length) return 0

  const merges = callMemoOrStaticFn(
    table,
    'getCellSelectionMergeBounds',
    table_getCellSelectionMergeBounds,
  )

  // A per-cell predicate requires enumeration, and so do merged cells: a
  // merge counts once, and after subtraction a merge can straddle several
  // final rectangles, which breaks per-rectangle arithmetic.
  if (typeof table.options.enableCellSelection === 'function' || merges.length) {
    const ids = new Set<string>()
    forEachSelectedCell(table, cell => ids.add(cell.id), true)
    return ids.size
  }

  const columns = getDisplayOrderedColumns(table)
  let count = 0
  for (const bound of bounds) {
    const selectable = columns
      .slice(bound.minColumnIndex, bound.maxColumnIndex + 1)
      .filter(allowsSelection)
    count += (bound.maxRowIndex - bound.minRowIndex + 1) * selectable.length
  }

  return count
}

/**
 * Returns the ids of all rows intersected by the selection.
 *
 * @example
 * ```ts
 * const rowIds = table_getCellSelectionRowIds(table)
 * ```
 */
export function table_getCellSelectionRowIds<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): Array<string> {
  const bounds = callMemoOrStaticFn(table, 'getCellSelectionBounds', table_getCellSelectionBounds)

  if (!bounds.length) return []

  const rows = table.getRowsInDisplayOrder()
  const seen = new Set<string>()
  const ids: Array<string> = []

  for (let i = 0; i < bounds.length; i++) {
    const bound = bounds[i]!
    for (let index = bound.minRowIndex; index <= bound.maxRowIndex; index++) {
      const row = rows[index]
      if (!row || seen.has(row.id)) continue
      seen.add(row.id)
      ids.push(row.id)
    }
  }

  return ids
}

/**
 * Returns the ids of all columns intersected by the selection.
 *
 * @example
 * ```ts
 * const columnIds = table_getCellSelectionColumnIds(table)
 * ```
 */
export function table_getCellSelectionColumnIds<
  TFeatures extends TableFeatures,
  TData extends RowData,
>(table: Table_Internal<TFeatures, TData>): Array<string> {
  const bounds = callMemoOrStaticFn(table, 'getCellSelectionBounds', table_getCellSelectionBounds)

  if (!bounds.length) return []

  const columns = getDisplayOrderedColumns(table)
  const seen = new Set<string>()
  const ids: Array<string> = []

  for (let i = 0; i < bounds.length; i++) {
    const bound = bounds[i]!
    for (let index = bound.minColumnIndex; index <= bound.maxColumnIndex; index++) {
      const column = columns[index]
      if (!column || seen.has(column.id)) continue
      if (!allowsSelection(column)) continue
      seen.add(column.id)
      ids.push(column.id)
    }
  }

  return ids
}

// Handlers

// Lattice: the parts of `cell_getSelectionStartHandler`.

const isRangeSelection = <TFeatures extends TableFeatures, TData extends RowData>(
  options: TableOptions_CellSelection<TFeatures, TData>,
  event: unknown,
): boolean =>
  options.enableCellRangeSelection !== false &&
  (options.isCellRangeSelectionEvent?.(event) ?? false)

const isMultiRangeSelection = <TFeatures extends TableFeatures, TData extends RowData>(
  options: TableOptions_CellSelection<TFeatures, TData>,
  event: unknown,
): boolean =>
  options.enableMultiCellRangeSelection !== false &&
  (options.isMultiCellRangeSelectionEvent?.(event) ?? false)

function startRange(
  old: CellSelectionState,
  { rowId, columnId }: CellCorner,
  { additive, exclude }: { additive: boolean; exclude: boolean },
): CellSelectionState {
  const range: CellSelectionRange = {
    anchorRowId: rowId,
    anchorColumnId: columnId,
    focusRowId: rowId,
    focusColumnId: columnId,
    ...(exclude ? { operation: 'exclude' as const } : {}),
  }
  return additive ? [...old, range] : [range]
}

const isDragEnabled = (options: {
  enableCellSelectionDrag?: boolean
  enableCellRangeSelection?: boolean
}): boolean =>
  options.enableCellSelectionDrag !== false && options.enableCellRangeSelection !== false

function startDrag(table: { _isSelectingCells?: boolean }, contextDocument: Document): void {
  // the open-drag flag is instance data, so closing it never writes state
  table._isSelectingCells = true

  const upHandler = () => {
    contextDocument.removeEventListener('mouseup', upHandler)
    table._isSelectingCells = false
  }
  contextDocument.addEventListener('mouseup', upHandler)
}

/**
 * Creates a handler that begins a selection at this cell.
 *
 * Follows `header_getResizeHandler`: the enable check is resolved once outside
 * the returned closure and guarded again inside it, the document is injectable
 * for SSR and cross-document rendering, and the document-level `mouseup`
 * listener is attached here so a drag released outside the table still ends.
 *
 * @example
 * ```tsx
 * <td onMouseDown={cell.getSelectionStartHandler()} />
 * ```
 */
export function cell_getSelectionStartHandler<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(cell: Cell<TFeatures, TData, TValue>, _contextDocument?: Document) {
  const canSelect = cell_getCanSelect(cell)

  return (e: unknown) => {
    if (!canSelect) return

    const table = cell.table
    const options = table.options
    const contextDocument = _contextDocument ?? (typeof document !== 'undefined' ? document : null)

    const isRangeEvent = isRangeSelection(options, e)
    const isMultiRangeEvent = isMultiRangeSelection(options, e)
    if (contextDocument && isDragEnabled(options)) startDrag(table, contextDocument)

    const rowId = cell.row.id
    const columnId = cell.column.id
    const shouldExclude =
      isMultiRangeEvent && callMemoOrStaticFn(cell, 'getIsSelected', cell_getIsSelected)

    const corner = { rowId, columnId }
    table_setCellSelection(table, old =>
      isRangeEvent && old.length
        ? extendRange(old, corner)
        : startRange(old, corner, { additive: isMultiRangeEvent, exclude: shouldExclude }),
    )
  }
}

/**
 * Creates a handler that extends the active range to this cell during a drag.
 *
 * No rAF coalescing is needed here, unlike the resize handler: `mouseenter`
 * fires once per cell boundary crossed rather than continuously, and deferring
 * it by a frame would only delay the highlight.
 *
 * @example
 * ```tsx
 * <td onMouseEnter={cell.getSelectionExtendHandler()} />
 * ```
 */
export function cell_getSelectionExtendHandler<
  TFeatures extends TableFeatures,
  TData extends RowData,
  TValue extends CellData = CellData,
>(cell: Cell<TFeatures, TData, TValue>) {
  const canSelect = cell_getCanSelect(cell)

  return (_e: unknown) => {
    if (!canSelect) return

    const table = cell.table

    if (!table._isSelectingCells) return

    const ranges = table.atoms.cellSelection?.get()
    const active = ranges?.[ranges.length - 1]

    if (!active) return

    const rowId = cell.row.id
    const columnId = cell.column.id

    // Avoid allocating and comparing a replacement range when pointer events
    // re-enter the cell the active range already focuses.
    if (active.focusRowId === rowId && active.focusColumnId === columnId) return

    table_setCellSelection(table, old => {
      if (!old.length) return old

      const next = old.slice(0, -1)

      next.push({
        ...old[old.length - 1]!,
        focusRowId: rowId,
        focusColumnId: columnId,
      })

      return next
    })
  }
}
