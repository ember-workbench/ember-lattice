import is from '@sindresorhus/is'
import type { ExportCell, ExportHeaderCell, ExportSheet } from './sheet'

export interface CsvOptions {
  /** Default `,`. */
  delimiter?: string
  /** Put a UTF-8 byte order mark first, for Excel. Default false. */
  bom?: boolean
  /** Default `\r\n` (RFC 4180). */
  eol?: string
  /**
   * Put `'` before text that starts with `=`, `+`, `-`, `@`, a tab or a CR, so that a
   * spreadsheet does not run it as a formula (CSV injection). Real numbers stay as they are.
   * Default true.
   */
  safe?: boolean
}

const FORMULA_START = /^[=+\-@\t\r]/

const quote = (text: string, delimiter: string) =>
  text.includes(delimiter) || /["\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text

const guard = (text: string) => (FORMULA_START.test(text) ? `'${text}` : text)
const guardOf = (safe: boolean) => (safe ? guard : (text: string) => text)

/** The label of each header group, over the first column of the group. */
function groupTexts(groups: ExportHeaderCell[], width: number): string[] {
  const texts = Array<string>(width).fill('')
  for (const group of groups) texts[group.start] = group.label
  return texts
}

/** Writes the sheet as CSV text: header groups, the header, the rows and the totals row. */
export function toCsv(sheet: ExportSheet, options: CsvOptions = {}): string {
  const { delimiter = ',', bom = false, eol = '\r\n', safe = true } = options
  const safeText = guardOf(safe)
  const textOf = (cell: ExportCell) => (is.number(cell.value) ? cell.text : safeText(cell.text))
  const line = (texts: string[]) => texts.map(text => quote(text, delimiter)).join(delimiter) + eol
  const cells = (row: ExportCell[]) => line(row.map(textOf))

  const groupLines = sheet.headerGroups.map(groups =>
    line(groupTexts(groups, sheet.columns.length).map(safeText)),
  )
  const header = line(sheet.columns.map(column => safeText(column.header)))
  const rows = sheet.rows.map(row => cells(row.cells))
  const totals = sheet.totals ? [cells(sheet.totals)] : []
  return (bom ? '\uFEFF' : '') + [...groupLines, header, ...rows, ...totals].join('')
}
