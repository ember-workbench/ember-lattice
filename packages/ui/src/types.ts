// The parts of a Lattice table and column that the UI reads and writes. The UI uses these
// structural types, so it works with a table of any features and any row type.
import is from '@sindresorhus/is'
import type { CellData, RowData, TableFeatures } from '@ember-lattice/core'
import type { GridColumn } from '@ember-lattice/ember'
import type { AggregateFn } from '@ember-lattice/protocol'

/** The filter UI of a column. `bigint` has the number ops and compares exactly. */
export type FilterKind = 'text' | 'number' | 'bigint' | 'date' | 'set'

/**
 * The part of a `@ember-lattice/column-types` `ColumnType` that the UI reads, in
 * `columnDef.meta.columnType`. A structural type: the UI does not import that package.
 */
export interface UiColumnType {
  readonly name: string
  /** The filter ops, the first op first. */
  readonly filterOps?: readonly string[]
  // Method syntax: a type of a narrower value (`ColumnType<number>`) fits it.
  format(value: unknown, locale?: string): string
  /** Reads a value from text. Bad text gives `undefined`. */
  parse?(text: string, locale?: string): unknown
}

/** The filter kind of each column type name. Other types get the text filter. */
const TYPE_KINDS: Record<string, FilterKind> = {
  number: 'number',
  money: 'number',
  decimal: 'number',
  percent: 'number',
  bigint: 'bigint',
  date: 'date',
  datetime: 'date',
  enum: 'set',
}

/** The UI options of a column, in `columnDef.meta.latticeUi`. */
export interface LatticeUiColumnMeta {
  /** The filter UI and the value type of the column. Default: `text`. */
  filter?: FilterKind
  /** `EditableHeader` calls this with the column ID and the new name. */
  onRename?: (columnId: string, name: string) => void
}

declare module '@ember-lattice/core' {
  // The parameter list must be the same as in core. The `_` parameters are not used.
  interface ColumnMeta<
    in out _TFeatures extends TableFeatures,
    in out _TData extends RowData,
    _TValue extends CellData = CellData,
  > {
    latticeUi?: LatticeUiColumnMeta
  }
}

declare module '@ember-lattice/ember' {
  /** The args of the UI on `<g.Column>`: each one goes to `meta.latticeUi` (ADR 0028). */
  interface LatticeColumnArgs {
    /** The filter UI and the value type of the column. Default: `text`. */
    filter?: FilterKind
    /** `EditableHeader` calls this with the column ID and the new name. */
    onRename?: (columnId: string, name: string) => void
  }
}

export interface UiColumn {
  id: string
  depth?: number
  columns: ReadonlyArray<UiColumn>
  columnDef: {
    header?: unknown
    meta?: { latticeUi?: LatticeUiColumnMeta; columnType?: UiColumnType }
  }
  getFilterValue?(): unknown
  setFilterValue?(value: unknown): void
  getCanFilter?(): boolean
  getIsFiltered?(): boolean
  getFacetedUniqueValues?(): Map<unknown, number>
  getCanSort?(): boolean
  getIsSorted?(): false | 'asc' | 'desc'
  toggleSorting?(desc?: boolean, multi?: boolean): void
  clearSorting?(): void
  getCanPin?(): boolean
  getIsPinned?(): false | 'start' | 'end'
  pin?(position: false | 'start' | 'end'): void
  getCanHide?(): boolean
  getIsVisible?(): boolean
  toggleVisibility?(value?: boolean): void
  getCanGroup?(): boolean
  getIsGrouped?(): boolean
  toggleGrouping?(): void
}

export interface UiRow {
  id: string
  getValue(columnId: string): unknown
  getIsSelected?(): boolean
}

export interface UiRowModel {
  rows: ReadonlyArray<UiRow>
  flatRows?: ReadonlyArray<UiRow>
}

/** "Show values as": the core `ShowValuesAs`. */
export type UiShowValuesAs = 'percentOfGrandTotal' | 'percentOfRowTotal' | 'percentOfColumnTotal'

/** The pivot state of the engine: the shape of the core `ColumnPivotingState`. */
export interface UiColumnPivoting {
  enabled: boolean
  by: string[]
  values: Array<{ column: string; fn: AggregateFn; as?: string; showAs?: UiShowValuesAs }>
}

export interface UiTable {
  getAllColumns(): ReadonlyArray<UiColumn>
  getAllLeafColumns(): ReadonlyArray<UiColumn>
  getColumn?(id: string): UiColumn | undefined
  getRowModel(): UiRowModel
  getCoreRowModel?(): UiRowModel
  getFilteredRowModel?(): UiRowModel
  getSelectedRowModel?(): UiRowModel
  setGlobalFilter?(value: unknown): void
  setColumnOrder?(order: string[]): void
  setGrouping?(grouping: string[]): void
  /** The client pivot of the engine (`columnPivotingFeature`). */
  setColumnPivoting?(state: UiColumnPivoting): void
  /** The table options atom of the engine: `subscribe` calls back after a change. */
  optionsStore?: {
    get(): { data?: unknown }
    subscribe(listener: (options: { data?: unknown }) => void): { unsubscribe(): void }
  }
  atoms: {
    columnPivoting?: { get(): UiColumnPivoting }
    globalFilter?: { get(): unknown }
    columnOrder?: { get(): string[] }
    grouping?: {
      get(): string[]
      subscribe?(listener: (grouping: string[]) => void): { unsubscribe(): void }
    }
    columnFilters?: { get(): Array<{ id: string; value: unknown }> }
    rowSelection?: { get(): Record<string, boolean> }
  }
}

/** The header text of a column: its `header` when it is a string, else its ID. */
export const headerText = (column: UiColumn): string =>
  is.string(column.columnDef.header) ? column.columnDef.header : column.id

/** The column type of a column (`meta.columnType`), when it has one. */
export const columnTypeOf = (column: UiColumn): UiColumnType | undefined =>
  column.columnDef.meta?.columnType

/** The filter kind of a column: `meta.latticeUi.filter`, else the kind of its column type. */
export const filterKind = (column: UiColumn): FilterKind =>
  column.columnDef.meta?.latticeUi?.filter ?? TYPE_KINDS[columnTypeOf(column)?.name ?? ''] ?? 'text'

const isUiColumn = (column: GridColumn): column is GridColumn & UiColumn =>
  'columns' in column && is.array(column.columns)

/** The column of a Grid slot as a UI column: an engine column has all of it. */
export const asUiColumn = (column: GridColumn): UiColumn | undefined =>
  isUiColumn(column) ? column : undefined
