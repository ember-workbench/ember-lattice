// The clipboard text of a cell range (plan section 7): TSV for spreadsheets and text editors, and
// an HTML table for rich editors.
import type { GridRange } from './types.ts'

/** A cell with a tab, a line end or a quote gets quotes, as spreadsheets write it. */
const quote = (text: string) => (/[\t\n\r"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)

export const toTsv = (rows: ReadonlyArray<readonly string[]>) =>
  rows.map(row => row.map(quote).join('\t')).join('\n')

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

export const toHtml = (rows: ReadonlyArray<readonly string[]>) =>
  `<table>${rows
    .map(row => `<tr>${row.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
    .join('')}</table>`

export const inRange = (range: GridRange, row: number, col: number) =>
  row >= range.minRowIndex &&
  row <= range.maxRowIndex &&
  col >= range.minColumnIndex &&
  col <= range.maxColumnIndex

/** The number of rows in a TSV text, as `parseTsv` of `@ember-lattice/editing` reads it. */
export function tsvRowCount(text: string): number {
  // The text after the last line end is a row when it is not empty.
  let rows = 0
  let rest = 0
  for (const [cell, end] of text.matchAll(CELLS)) {
    rest += /^""?$/.test(cell) ? 0 : cell.length
    if (end !== '\n' && end !== '\r' && end !== '\r\n') continue
    rows++
    rest = 0
  }
  return rest > 0 ? rows + 1 : rows
}

/** A cell and the tab or the line end after it. A quote is special only at the start of a cell. */
const CELLS = /(?:"[^"]*(?:""[^"]*)*"?)?[^\t\r\n]*(\t|\r\n|\r|\n|$)/g
