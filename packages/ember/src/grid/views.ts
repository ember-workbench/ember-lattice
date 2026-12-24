// What the rows and the headers of LatticeGrid render: the column slots, the row views, and the
// text and the styles of a cell.
import { htmlSafe } from '@ember/template'
import type { SafeString } from '@ember/template'
import type { ComponentLike } from '@glint/template'
import is from '@sindresorhus/is'
import type {
  GridCell,
  GridColumn,
  GridGroupInfo,
  GridHeader,
  GridRow,
  LatticeCellSignature,
  LatticeColumnMeta,
  LatticeHeaderLabelSignature,
  LatticeHeaderSignature,
  PinSide,
} from './types.ts'

export const DEFAULT_COLUMN_SIZE = 150
export const MIN_COLUMN_SIZE = 20
export const MAX_COLUMN_SIZE = 2000

/** The limits of a row height in a row resize: `SIZE_LIMITS.row` of `@ember-lattice/sheet`. */
export const MIN_ROW_SIZE = 16
export const MAX_ROW_SIZE = 400

/**
 * One leaf column in a row. The list has all columns in their order, so a change of the column
 * range never moves a cell element: it only adds or removes cells (focus stays on the cell).
 */
export interface ColumnSlot {
  key: string
  column: GridColumn
  /** False for a center column outside the range: it has no element. */
  rendered: boolean
  /** A spacer before the cell, for the center columns before it that are not rendered. */
  gap: SafeString | null
  /** The 1-based `aria-colindex`. */
  aria: number
  pin: PinSide
  size: number
  style: SafeString
  component: ComponentLike<LatticeCellSignature> | null
  /** The template form: the column has a `<:cell>` block (`meta.lattice.cellBlock`). */
  block: boolean
  full: boolean
  /** The template form: the column has a `<:header>` block. */
  headerBlock: boolean
  /** The template form: the column has a `<:headerEnd>` block. */
  headerEndBlock: boolean
  /** The header slot component (`meta.lattice.header`). */
  headerSlot: ComponentLike<LatticeHeaderSignature> | null
  /** The component in place of the header label text (`meta.lattice.headerLabel`). */
  headerLabel: ComponentLike<LatticeHeaderLabelSignature> | null
  /** The row number column: the cell shows the display position. */
  rowNumber: boolean
  /** The cell has a row drag handle. */
  rowDrag: boolean
  /** `meta.lattice.cellDescription` and `cellInvalid`. */
  describe: LatticeColumnMeta['cellDescription'] | null
  invalid: LatticeColumnMeta['cellInvalid'] | null
}

/** A merged cell, or a cell that a merged cell covers (`covered`). */
export interface CellMerge {
  covered: boolean
  /** The spacer in place of a covered cell, or null for no element. */
  spacer: SafeString | null
  rowSpan?: number | undefined
  colSpan?: number | undefined
  style?: SafeString
}

/** The cells of a row and the spacer after the center range when no column is end-pinned. */
export interface RowLayout {
  slots: ColumnSlot[]
  tail: SafeString | null
}

/** A header cell in a group row. */
export interface GroupSlot {
  key: string
  header: GridHeader
  label: string
  aria: number
  colSpan: number
  pin: PinSide
  style: SafeString
}

/** A data row in a slot or in the held layer. */
export interface RowView {
  row: GridRow
  id: string
  /** The 0-based index in the row model. */
  index: number
  /** True for the active row: it stays rendered also outside the range. */
  held: boolean
  style: SafeString
  /** The 1-based `aria-level` in a treegrid. */
  level: number | undefined
  group: GridGroupInfo | undefined
  /** `aria-expanded`: a group row or a tree row with sub rows. */
  expanded: 'true' | 'false' | undefined
  /** True for a tree row with sub rows: its first cell has a toggle before the value. */
  treeToggle: boolean
  /** True for an open group or tree row: it sticks under the header while its rows scroll. */
  sticky: boolean
  /** A pinned row (the engine row pinning): it stays at the top or the bottom of the view. */
  pinned: 'top' | 'bottom' | undefined
  /** True for a full-width row (`@isFullWidthRow`): one cell across all columns. */
  fullWidth: boolean
}

/** The detail row of a master row (`@detailRow`): one cell across all columns. */
export interface DetailView {
  row: undefined
  master: GridRow
  id: string
  index: number
  held: boolean
  style: SafeString
}

/** A row that is not loaded: skeleton cells, `aria-busy`, or `data-failed`. */
export interface SkeletonView {
  row: undefined
  id: string
  index: number
  held: boolean
  failed: boolean
  style: SafeString
  level: number | undefined
}

export type AnyView = RowView | SkeletonView | DetailView

export const asRowView = (view: AnyView): RowView | undefined => (view.row ? view : undefined)

export const asDetail = (view: AnyView): DetailView | undefined =>
  !view.row && 'master' in view ? view : undefined

export const asSkeleton = (view: AnyView): SkeletonView | undefined =>
  view.row || 'master' in view ? undefined : view

export const px = (n: number) => `${n}px`

export const sizeOf = (column: GridColumn) => column.getSize?.() ?? DEFAULT_COLUMN_SIZE

/** The limits of a user resize: `minSize` and `maxSize` of the column, in the limits of the grid. */
export const minSizeOf = (column: GridColumn) => column.columnDef.minSize ?? MIN_COLUMN_SIZE

export const maxSizeOf = (column: GridColumn) =>
  Math.min(column.columnDef.maxSize ?? MAX_COLUMN_SIZE, MAX_COLUMN_SIZE)

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max)

export const textOf = (value: unknown) => (is.string(value) ? value : null)

/** The header text: the string `header` of the column def, or its result, or the column ID. */
export function headerLabel(header: GridHeader): string {
  const def = header.column.columnDef.header
  if (is.function(def)) {
    const result: unknown = Reflect.apply(def, undefined, [header.getContext()])
    return textOf(result) ?? header.column.id
  }
  return textOf(def) ?? header.column.id
}

export const columnStyle = (size: number, pin: PinSide, inset: number, align?: string) =>
  htmlSafe(
    `inline-size: ${px(size)}` +
      (pin ? `; inset-inline-${pin}: ${px(inset)}` : '') +
      (align ? `; text-align: ${align}` : ''),
  )

export const cellOf = (row: GridRow, column: GridColumn): GridCell => {
  const cell = row.getAllCellsByColumnId()[column.id]
  if (!cell) throw new Error(`LatticeGrid: row ${row.id} has no cell for column ${column.id}`)
  return cell
}

export const cellText = (row: GridRow, column: GridColumn, locale?: string) =>
  formatValue(column, row.getValue(column.id), locale)

export const formatValue = (column: GridColumn, value: unknown, locale?: string) => {
  const meta = column.columnDef.meta
  if (meta?.lattice?.format) return meta.lattice.format(value)
  // A column type of `@ember-lattice/column-types` shows its value in the locale.
  if (meta?.columnType) return meta.columnType.format(value, locale)
  // A value that is not a primitive needs a `format` to show as text. NaN shows as no text.
  if (is.string(value)) return value
  if (is.number(value) || is.boolean(value) || is.bigint(value)) return String(value)
  return ''
}

export const isPinned = (pin: PinSide) => (pin ? pin : undefined)

/** A full cell is keyed by row ID (ADR 0002): a new component for each new row. */
export const isFull = (column: GridColumn) => {
  const lattice = column.columnDef.meta?.lattice
  const custom = lattice?.cell !== undefined || lattice?.cellBlock === true
  return custom && lattice?.cellKind !== 'cheap'
}

/** The fields of a center column outside the range. */
export const HIDDEN = {
  rendered: false,
  gap: null,
  pin: false,
  style: htmlSafe(''),
  component: null,
  block: false,
  full: false,
  headerBlock: false,
  headerEndBlock: false,
  headerSlot: null,
  headerLabel: null,
  rowNumber: false,
  rowDrag: false,
  describe: null,
  invalid: null,
} as const

/** Where the cells of a column go in the rows. */
interface ColumnPlace {
  /** The 1-based `aria-colindex`. */
  aria: number
  pin: PinSide
  /** The sizes of the pinned columns nearer the edge, in px. */
  inset: number
  /** A spacer before the cell. */
  gap: SafeString | null
}

/** The parts of a slot that come from `meta.lattice` of the column. */
const cellPartsOf = (lattice: LatticeColumnMeta) => ({
  component: lattice.cell ?? null,
  block: lattice.cellBlock === true,
  rowNumber: lattice.rowNumber === true,
  rowDrag: lattice.rowDrag === true,
  describe: lattice.cellDescription ?? null,
  invalid: lattice.cellInvalid ?? null,
})

const headerPartsOf = (lattice: LatticeColumnMeta) => ({
  headerBlock: lattice.headerBlock === true,
  headerEndBlock: lattice.headerEndBlock === true,
  headerSlot: lattice.header ?? null,
  headerLabel: lattice.headerLabel ?? null,
})

/** The slot of a rendered column. */
export function columnSlot(column: GridColumn, place: ColumnPlace): ColumnSlot {
  const lattice = column.columnDef.meta?.lattice ?? {}
  const size = sizeOf(column)
  return {
    key: column.id,
    column,
    rendered: true,
    gap: place.gap,
    aria: place.aria,
    pin: place.pin,
    size,
    style: columnStyle(size, place.pin, place.inset, lattice.align),
    full: isFull(column),
    ...cellPartsOf(lattice),
    ...headerPartsOf(lattice),
  }
}
