// Find and replace.
import { toStored } from '@ember-lattice/formula'
import type { CellRef, SheetOp } from '@ember-lattice/formula'
import { parseInput, setCellOp } from './input.ts'
import type { Sheet } from './sheet.ts'
import type { Workbook } from './workbook.ts'

export interface SearchOptions {
  matchCase?: boolean
  formulas?: boolean
}

function searchText(book: Workbook, sheet: Sheet, row: string, col: string, formulas: boolean) {
  return formulas && sheet.cell(row, col)?.formula
    ? book.formulaText(sheet.id, row, col)
    : book.display(sheet.id, row, col).text
}

export function find(book: Workbook, query: string, options: SearchOptions): CellRef[] {
  const norm = (s: string) => (options.matchCase ? s : s.toLowerCase())
  const q = norm(query)
  return book.sheets.flatMap(sheet => {
    const rowIndex = new Map(sheet.rows.map((id, i) => [id, i]))
    const colIndex = new Map(sheet.cols.map((id, i) => [id, i]))
    return (
      [...sheet.entries()]
        // The engine can report a value for a cell that is gone in the meantime.
        .filter(([row, col]) => rowIndex.has(row) && colIndex.has(col))
        .filter(([row, col]) =>
          norm(searchText(book, sheet, row, col, !!options.formulas)).includes(q),
        )
        .map(([row, col]) => ({ sheet: sheet.id, row, col }))
        .sort(
          (a, b) =>
            rowIndex.get(a.row)! - rowIndex.get(b.row)! ||
            colIndex.get(a.col)! - colIndex.get(b.col)!,
        )
    )
  })
}

/** The ops that replace `query` in the raw text of the cells. */
export function replaceOps(
  book: Workbook,
  query: string,
  replacement: string,
  options: SearchOptions,
): SheetOp[] {
  const flags = options.matchCase ? 'g' : 'gi'
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags)
  return book.find(query, options).flatMap(ref => {
    const cell = book.sheet(ref.sheet).cell(ref.row, ref.col)
    if (cell?.formula && !options.formulas) return []
    const text = book.formulaText(ref.sheet, ref.row, ref.col)
    // A function, so `$$` and `$&` in the replacement are plain text.
    const next = text.replace(pattern, () => replacement)
    // The query can be only in the shown text, for example the comma of `1,234`.
    if (next === text) return []
    return [setCellOp(ref, parseInput(next), f => toStored(f, ref.sheet, book.refs()))]
  })
}
