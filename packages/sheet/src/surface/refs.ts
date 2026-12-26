// The objects in the table of a `LatticeSheet`: the row `original` and the cell value.
import type { SheetSurface } from './surface.ts'

/** The `original` of each table row. */
export class SheetRowRef {
  readonly id: string
  readonly surface: SheetSurface
  /** The ID of the sheet of the row: two sheets can have the same row IDs. */
  readonly sheet: string
  constructor(id: string, surface: SheetSurface, sheet = surface.sheetId) {
    this.id = id
    this.surface = surface
    this.sheet = sheet
  }
}

/**
 * The value of a sheet cell in the table: the cell position and the editor text (the A1 formula
 * or the raw value) at the time of the read. The `EditController` keeps it as the value before an
 * edit (for undo), and a fill gives it to the target cells (the formula moves).
 */
export class SheetCellValue {
  readonly surface: SheetSurface
  readonly sheet: string
  readonly row: string
  readonly col: string
  readonly text: string
  constructor(surface: SheetSurface, sheet: string, row: string, col: string, text: string) {
    this.surface = surface
    this.sheet = sheet
    this.row = row
    this.col = col
    this.text = text
  }

  toString(): string {
    return this.text
  }
}
