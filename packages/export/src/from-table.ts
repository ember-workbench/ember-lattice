// Builds an `ExportSheet` from a `@ember-lattice/core` table. The types here are structural:
// a table with any feature set fits, so this package imports nothing from core or Ember.
import is from '@sindresorhus/is'
import type { CellValue, ExportCell, ExportHeaderCell, ExportSheet } from './sheet'

export interface ExportTableColumn {
  id: string
  columnDef: {
    header?: unknown
    aggregationFn?: unknown
    meta?: { lattice?: { format?: (value: unknown) => string } }
  }
  getSize?(): number
  getAggregationValue?(): unknown
}

export interface ExportTableRow {
  id: string
  depth?: number
  getValue(columnId: string): unknown
  getIsGrouped?(): boolean
  getIsSelected?(): boolean
}

export interface ExportTable {
  getHeaderGroups(): ReadonlyArray<{
    headers: ReadonlyArray<{ colSpan: number; isPlaceholder: boolean; column: ExportTableColumn }>
  }>
  getVisibleLeafColumns?(): ReadonlyArray<ExportTableColumn>
  getAllLeafColumns(): ReadonlyArray<ExportTableColumn>
  getRowModel(): { rows: ReadonlyArray<ExportTableRow> }
}

export interface FromTableOptions {
  /** Only the visible columns, with their header groups. Default true. */
  visibleOnly?: boolean
  /** Only the selected rows. Default false. */
  selectedOnly?: boolean
  /** Use `meta.lattice.format` for the cell text. Default true. */
  formatted?: boolean
  /** Add a totals row from the column aggregations. Default false. */
  totals?: boolean
}

const DEFAULT_WIDTH = 150

const headerText = (column: ExportTableColumn) =>
  is.string(column.columnDef.header) ? column.columnDef.header : column.id

function toValue(value: unknown): CellValue {
  if (is.nullOrUndefined(value)) return null
  if (is.string(value) || is.number(value) || is.boolean(value) || is.date(value)) return value
  return String(value)
}

function cellOf(column: ExportTableColumn, raw: unknown, formatted: boolean): ExportCell {
  const value = toValue(raw)
  if (value === null) return { value, text: '' }
  const format = formatted ? column.columnDef.meta?.lattice?.format : undefined
  if (format) return { value, text: format(raw) }
  return { value, text: is.validDate(value) ? value.toISOString() : String(value) }
}

type HeaderGroup = ReturnType<ExportTable['getHeaderGroups']>[number]

function headerCells(group: HeaderGroup): ExportHeaderCell[] {
  let start = 0
  return group.headers.flatMap(header => {
    const at = start
    start += header.colSpan
    return header.isPlaceholder
      ? []
      : [{ label: headerText(header.column), start: at, span: header.colSpan }]
  })
}

// shortcut: header groups only for the visible columns; the hidden columns have no header in
// `getHeaderGroups()`. Build them from the column defs if `visibleOnly: false` needs them.
const headerGroupsOf = (table: ExportTable, visibleOnly: boolean) =>
  visibleOnly ? table.getHeaderGroups().slice(0, -1).map(headerCells) : []

function rowsOf(table: ExportTable, selectedOnly: boolean) {
  const { rows } = table.getRowModel()
  return rows.filter(row => !selectedOnly || row.getIsSelected?.() === true)
}

const leavesOf = (table: ExportTable, visibleOnly: boolean) =>
  (visibleOnly ? table.getVisibleLeafColumns?.() : undefined) ?? table.getAllLeafColumns()

const totalOf = (column: ExportTableColumn) =>
  column.columnDef.aggregationFn ? column.getAggregationValue?.() : null

export function fromTable(table: ExportTable, options: FromTableOptions = {}): ExportSheet {
  const { visibleOnly = true, selectedOnly = false, formatted = true, totals = false } = options
  const leaves = leavesOf(table, visibleOnly)
  const headerGroups = headerGroupsOf(table, visibleOnly)
  const rows = rowsOf(table, selectedOnly).map(row => ({
    id: row.id,
    level: row.depth ?? 0,
    group: row.getIsGrouped?.() ?? false,
    cells: leaves.map(column => cellOf(column, row.getValue(column.id), formatted)),
  }))

  return {
    columns: leaves.map(column => ({
      id: column.id,
      header: headerText(column),
      width: column.getSize?.() ?? DEFAULT_WIDTH,
    })),
    headerGroups,
    rows,
    ...(totals && {
      totals: leaves.map(column => cellOf(column, totalOf(column), formatted)),
    }),
  }
}
