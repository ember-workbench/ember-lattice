// Ported from TanStack Table (MIT, Copyright (c) 2016 Tanner Linsley), packages/table-core/src/core/featureStubs.ts @ 9.3.1.
import type { Table_CellSelection } from '../features/cell-selection/cellSelectionFeature.types.ts'
import type { Table_ColumnGrouping } from '../features/column-grouping/columnGroupingFeature.types.ts'
import type { Table_ColumnOrdering } from '../features/column-ordering/columnOrderingFeature.types.ts'
import type {
  ColumnPinningPosition,
  Table_ColumnPinning,
} from '../features/column-pinning/columnPinningFeature.types.ts'
import type {
  Column_ColumnVisibility,
  Row_ColumnVisibility,
  Table_ColumnVisibility,
} from '../features/column-visibility/columnVisibilityFeature.types.ts'
import type {
  Column_GlobalFiltering,
  Table_GlobalFiltering,
} from '../features/global-filtering/globalFilteringFeature.types.ts'
import type { FilterFn } from '../features/column-filtering/columnFilteringFeature.types.ts'
import type { Table_RowAggregation } from '../features/row-aggregation/rowAggregationFeature.types.ts'
import type {
  Row_RowExpanding,
  Table_RowExpanding,
} from '../features/row-expanding/rowExpandingFeature.types.ts'
import type { Table_RowPagination } from '../features/row-pagination/rowPaginationFeature.types.ts'
import type { Table_RowSorting } from '../features/row-sorting/rowSortingFeature.types.ts'
import type { Cell } from '../types/Cell.ts'
import type { Column } from '../types/Column.ts'
import type { Row } from '../types/Row.ts'
import type { Table_Internal } from '../types/Table.ts'
import type { TableFeatures } from '../types/TableFeatures.ts'
import type { RowData } from '../types/type-utils.ts'
import type { RowModel } from './row-models/coreRowModelsFeature.types.ts'

/**
 * Stubs for optional features, used by the core and by any feature or row
 * model that reads another feature.
 *
 * Importing a feature's code from shared code would bundle that feature into
 * every table that uses the shared code, registered or not. A stub instead
 * calls a member the feature declares on its table, column, or row type and
 * assigns when it is registered, and otherwise behaves as if the feature were
 * absent. Members that only other features use are `_`-prefixed and marked
 * `@internal`, such as `table._expandRows`.
 *
 * How code in this package reaches other code:
 *
 * - Its own feature: call the static function, or `callMemoOrStaticFn` to use
 *   the feature's memoized API.
 * - The core: import it. Every table bundles the core.
 * - Another feature's state: read `table.atoms.<slice>?.get()`.
 * - Another feature's APIs: call a stub from this file, adding one if needed.
 * - A feature it requires, such as column resizing requiring column sizing:
 *   import it.
 *
 * Features assign functions, internal ones included, with `assignTableAPIs` or
 * `assignPrototypeAPIs`, and keep the `init*InstanceData` hooks for mutable
 * per-instance state. The `import/no-restricted-paths` lint rule rejects value
 * imports between feature folders outside an explicit list.
 *
 * Internal: not exported from any package entry point.
 */

// Column visibility

/** Whether a column is visible; every column is without the feature. */
export function getIsColumnVisible(column: object): boolean {
  return (column as Partial<Column_ColumnVisibility>).getIsVisible?.() ?? true
}

/** Visible leaf columns; all leaf columns without the feature. */
export function getVisibleLeafColumns<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): Array<Column<TFeatures, TData, unknown>> {
  return (
    (table as Partial<Table_ColumnVisibility<TFeatures, TData>>).getVisibleLeafColumns?.() ??
    table.getAllLeafColumns()
  )
}

/**
 * A row's visible cells; all cells, in leaf column order, without the
 * feature.
 */
export function getVisibleCells<TFeatures extends TableFeatures, TData extends RowData>(
  row: Row<TFeatures, TData>,
): Array<Cell<TFeatures, TData, unknown>> {
  return (
    (row as Partial<Row_ColumnVisibility<TFeatures, TData>>).getVisibleCells?.() ??
    row.getAllCells()
  )
}

/** A row's visible cells by column id; all cells without the feature. */
export function getVisibleCellsByColumnId<TFeatures extends TableFeatures, TData extends RowData>(
  row: Row<TFeatures, TData>,
): Record<string, Cell<TFeatures, TData, unknown>> {
  return (
    (row as Partial<Row_ColumnVisibility<TFeatures, TData>>).getVisibleCellsByColumnId?.() ??
    row.getAllCellsByColumnId()
  )
}

// Column ordering and grouping

/**
 * Orders leaf columns for display. The column ordering feature applies
 * `columnOrder` and moves grouped columns. Without it, the grouping feature
 * still moves grouped columns, and without either the order is unchanged.
 */
export function orderLeafColumns<TFeatures extends TableFeatures, TData extends RowData, TColumn>(
  table: Table_Internal<TFeatures, TData>,
  columns: Array<TColumn>,
): Array<TColumn> {
  const orderedTable = table as Partial<
    Table_ColumnOrdering<TFeatures, TData> & Table_ColumnGrouping<TFeatures, TData>
  >
  const leafColumns = columns as Array<Column<TFeatures, TData, unknown>>
  return (orderedTable.getOrderColumnsFn?.()(leafColumns) ??
    orderedTable._orderGroupedColumns?.(leafColumns) ??
    columns) as Array<TColumn>
}

// Column pinning

/**
 * Orders items that each belong to a leaf column, such as visible leaf columns
 * or a row's visible cells, with start-pinned items first and end-pinned items
 * last. Without the feature, nothing is pinned and the order is unchanged.
 */
export function orderByColumnPinning<TFeatures extends TableFeatures, TData extends RowData, TItem>(
  table: Table_Internal<TFeatures, TData>,
  items: Array<TItem>,
  getColumnId: (item: TItem) => string,
  getItemsByColumnId?: () => Record<string, TItem | undefined>,
): Array<TItem> {
  return (
    (table as Partial<Table_ColumnPinning<TFeatures, TData>>)._orderByColumnPinning?.(
      items,
      getColumnId,
      getItemsByColumnId,
    ) ?? items
  )
}

/**
 * Visible leaf columns in a pinning region. Without the feature, nothing is
 * pinned: the start and end regions are empty, and the center region and the
 * full list (`position` omitted) hold every visible leaf column.
 */
export function getPinnedVisibleLeafColumns<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  position?: ColumnPinningPosition | 'center',
): Array<Column<TFeatures, TData, unknown>> {
  return (
    (table as Partial<Table_ColumnPinning<TFeatures, TData>>).getPinnedVisibleLeafColumns?.(
      position!,
    ) ?? (position && position !== 'center' ? [] : getVisibleLeafColumns(table))
  )
}

// Global filtering

/** The resolved global filter function, if the feature is registered. */
export function getGlobalFilterFn<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): FilterFn<TFeatures, TData> | undefined {
  return (table as Partial<Table_GlobalFiltering<TFeatures, TData>>).getGlobalFilterFn?.()
}

/** Whether a column takes part in global filtering; none do without the feature. */
export function getCanGlobalFilter(column: object): boolean {
  return (column as Partial<Column_GlobalFiltering>).getCanGlobalFilter?.() ?? false
}

/**
 * The columns that a facet reads. The global context aggregates values across every column that
 * participates in global filtering.
 */
export function getFacetedColumnIds<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  columnId: string,
): Array<string> {
  if (columnId !== '__global__') return [columnId]
  return table
    .getAllLeafColumns()
    .filter(column => getCanGlobalFilter(column))
    .map(column => column.id)
}

// Row expanding

/**
 * Lists expanded sub-rows inline below their parents. Without the feature no
 * row is expanded, so the row model is returned as is.
 */
export function expandRowModel<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
  rowModel: RowModel<TFeatures, TData>,
): RowModel<TFeatures, TData> {
  return (
    (table as Partial<Table_RowExpanding<TFeatures, TData>>)._expandRows?.(rowModel) ?? rowModel
  )
}

/**
 * Whether every parent of a row is expanded. Without the feature no row is
 * expanded, so only a top-level row qualifies.
 */
export function getIsAllParentsExpanded(row: { parentId?: string }): boolean {
  return (row as Partial<Row_RowExpanding>).getIsAllParentsExpanded?.() ?? !row.parentId
}

// Auto resets

/** Resets expanded state if row expanding is registered. */
export function autoResetExpanded<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): void {
  ;(table as Partial<Table_RowExpanding<TFeatures, TData>>).autoResetExpanded?.()
}

/** Resets the page index if row pagination is registered. */
export function autoResetPageIndex<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): void {
  ;(table as Partial<Table_RowPagination<TFeatures, TData>>).autoResetPageIndex?.()
}

/** Resets sorting if row sorting is registered. */
export function autoResetSorting<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): void {
  ;(table as Partial<Table_RowSorting<TFeatures, TData>>).autoResetSorting?.()
}

/** Resets cell selection if cell selection is registered. */
export function autoResetCellSelection<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): void {
  ;(table as Partial<Table_CellSelection<TFeatures, TData>>).autoResetCellSelection?.()
}

// Row aggregation

/**
 * The aggregation executor `rowAggregationFeature` assigns to the table, or
 * `undefined` when the feature is not registered.
 */
export function getAggregateColumnValue<TFeatures extends TableFeatures, TData extends RowData>(
  table: Table_Internal<TFeatures, TData>,
): Table_RowAggregation['_aggregateColumnValue'] | undefined {
  return (table as Partial<Table_RowAggregation>)._aggregateColumnValue
}
