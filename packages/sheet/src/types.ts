import type { CellData, CellStyle, CellValue, SheetData, SheetOp } from '@ember-lattice/formula'

/** One cell. A missing field is empty. The record is replaced on each change, never mutated. */
export interface Cell {
  value?: CellValue
  /** The stored ID form, with `=`. */
  formula?: string
  /** The value from the engine. For a plain value, the value itself. */
  computed?: CellValue
  /** An Excel number format code. */
  format?: string
  /** A key of `Workbook.styles`. */
  style?: string
  note?: string
}

/** A rectangle on one sheet, by the IDs of its top-left and bottom-right cells. */
export interface Area {
  start: { row: string; col: string }
  end: { row: string; col: string }
}

type CompareOp = '>' | '<' | '>=' | '<=' | '=' | '<>'

export type ConditionalRule = { id: string; range: Area } & (
  | { kind: 'value'; op: CompareOp; value: number | string; style: CellStyle }
  | { kind: 'between'; min: number; max: number; style: CellStyle }
  /** Colors are `#rrggbb`. */
  | { kind: 'colorScale'; min: string; max: string; mid?: string }
  | { kind: 'dataBar'; color: string }
  /** A stored formula for the top-left cell. Relative refs move with each cell, as in Excel. */
  | { kind: 'formula'; formula: string; style: CellStyle }
)

export interface ConditionalResult {
  style?: CellStyle
  fill?: string
  /** The bar length from 0 to 1. */
  bar?: { length: number; color: string }
}

export interface Validation {
  id: string
  range: Area
  rule:
    | { kind: 'list'; values: string[] }
    | { kind: 'range'; min?: number; max?: number }
    /** A stored formula for the top-left cell. A ref to the cell itself reads the new value. */
    | { kind: 'formula'; formula: string }
  /** The note to show when the input is not valid. */
  message?: string
}

export type InputResult = { ok: true } | { ok: false; message: string }

/** The ops of the sheet model. The engine gets only the `SheetOp` part. */
export type WorkbookOp =
  | SheetOp
  | { type: 'setNote'; sheet: string; row: string; col: string; note: string | null }
  | { type: 'freeze'; sheet: string; rows: number; cols: number }
  /** Column widths in px by column ID. Null goes back to the default width. */
  | { type: 'resizeCols'; sheet: string; sizes: Record<string, number | null> }
  /** Row heights in px by row ID. Null goes back to the default height. */
  | { type: 'resizeRows'; sheet: string; sizes: Record<string, number | null> }
  | { type: 'addRule'; sheet: string; rule: ConditionalRule }
  | { type: 'removeRule'; sheet: string; id: string }
  | { type: 'addValidation'; sheet: string; validation: Validation }
  | { type: 'removeValidation'; sheet: string; id: string }

export interface WorkbookCellData extends CellData {
  format?: string
  style?: string
  note?: string
}

export interface WorkbookSheetData extends Omit<SheetData, 'cells'> {
  cells: WorkbookCellData[]
  frozen?: { rows: number; cols: number }
  /** The column widths that are not the default, by column ID. */
  colSizes?: Record<string, number>
  /** The row heights that are not the default, by row ID. */
  rowSizes?: Record<string, number>
  merges?: Area[]
  rules?: ConditionalRule[]
  validations?: Validation[]
}

export interface WorkbookDoc {
  sheets: WorkbookSheetData[]
  names?: { name: string; ref: string }[]
  styles?: Record<string, CellStyle>
}
