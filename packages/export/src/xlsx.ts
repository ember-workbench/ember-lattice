// XLSX through IronCalc (plan 8.5). The caller loads `@ironcalc/wasm-xlsx` and gives it here,
// so this package has no hard dependency on the 2.5 MB engine (ADR 0006, decision 2).
import is from '@sindresorhus/is'
import type { CellValue, ExportCell, ExportColumn, ExportHeaderCell, ExportSheet } from './sheet'

interface Area {
  sheet: number
  row: number
  column: number
  width: number
  height: number
}

/** The part of IronCalc's `Model` that `toXlsx` uses. */
export interface XlsxModel {
  setUserInput(sheet: number, row: number, column: number, input: string): void
  updateRangeStyle(range: Area, stylePath: string, value: string): void
  setColumnsWidth(sheet: number, columnStart: number, columnEnd: number, width: number): void
  setFrozenRowsCount(sheet: number, count: number): void
  mergeCells(range: Area): void
  evaluate(): void
  toXlsx(): Uint8Array
}

/** The `@ironcalc/wasm-xlsx` module, after its WASM is loaded (`await init()`). */
export interface IronCalcXlsx {
  Model: new (name: string, locale: string, timezone: string, languageId: string) => XlsxModel
}

export interface XlsxOptions {
  /** Default `Sheet1`. */
  sheetName?: string
}

const DAY_MS = 86_400_000
/** Days from the Excel epoch (1899-12-30) to 1970-01-01. */
const UNIX_EPOCH_SERIAL = 25_569

function dateInput(ms: number) {
  return {
    text: String(ms / DAY_MS + UNIX_EPOCH_SERIAL),
    format: ms % DAY_MS === 0 ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm:ss',
  }
}

function input(value: CellValue): { text: string; format?: string } {
  if (value === null) return { text: '' }
  if (is.validDate(value)) return dateInput(value.getTime())
  if (is.boolean(value)) return { text: value ? 'TRUE' : 'FALSE' }
  if (is.number(value) && Number.isFinite(value)) return { text: String(value) }
  // A leading `'` makes IronCalc keep the input as text: no formula, no number parse.
  return { text: `'${String(value)}` }
}

/** Writes rows into sheet 0 of the model. Rows and columns in IronCalc are 1-based. */
class SheetWriter {
  constructor(
    private readonly model: XlsxModel,
    private readonly width: number,
  ) {}

  bold(row: number) {
    const area = { sheet: 0, row, column: 1, width: this.width, height: 1 }
    this.model.updateRangeStyle(area, 'font.b', 'true')
  }

  headerGroups(row: number, groups: ExportHeaderCell[]) {
    for (const { label, start, span } of groups) {
      this.model.setUserInput(0, row, start + 1, input(label).text)
      if (span > 1) {
        this.model.mergeCells({ sheet: 0, row, column: start + 1, width: span, height: 1 })
      }
    }
    this.bold(row)
  }

  header(row: number, columns: ExportColumn[]) {
    columns.forEach((column, c) => {
      this.model.setUserInput(0, row, c + 1, input(column.header).text)
      this.model.setColumnsWidth(0, c + 1, c + 1, column.width)
    })
    this.bold(row)
    this.model.setFrozenRowsCount(0, row)
  }

  cells(row: number, cells: ExportCell[]) {
    cells.forEach((cell, c) => {
      const { text, format } = input(cell.value)
      if (text === '') return
      this.model.setUserInput(0, row, c + 1, text)
      if (format) {
        const area = { sheet: 0, row, column: c + 1, width: 1, height: 1 }
        this.model.updateRangeStyle(area, 'num_fmt', format)
      }
    })
  }
}

/** Writes the sheet as an XLSX file. */
export function toXlsx(
  sheet: ExportSheet,
  ironcalc: IronCalcXlsx,
  options: XlsxOptions = {},
): Uint8Array {
  const model = new ironcalc.Model(options.sheetName ?? 'Sheet1', 'en', 'UTC', 'en')
  const writer = new SheetWriter(model, sheet.columns.length)
  let row = 1
  for (const groups of sheet.headerGroups) writer.headerGroups(row++, groups)
  writer.header(row++, sheet.columns)
  // shortcut: IronCalc 0.9.1 has no row outline API, so a group row is bold and its level is
  // not in the file. Use outline levels when IronCalc has them.
  for (const data of sheet.rows) {
    writer.cells(row, data.cells)
    if (data.group) writer.bold(row)
    row++
  }
  if (sheet.totals) {
    writer.cells(row, sheet.totals)
    writer.bold(row)
  }
  model.evaluate()
  return model.toXlsx()
}
