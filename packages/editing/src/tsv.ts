// Clipboard text: tab-separated values, with the quotes that spreadsheets write around a cell
// that holds a tab, a line end or a quote.

const isLineEnd = (c: string | undefined) => c === '\n' || c === '\r'

/** Reads the quoted part that starts at the quote `i`. `end` is the index after it. */
function readQuoted(text: string, i: number): { cell: string; end: number } {
  let cell = ''
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j]!
    if (c !== '"') cell += c
    // Two quotes are one quote of the cell.
    else if (text[j + 1] === '"') cell += text[++j]
    else return { cell, end: j + 1 }
  }
  return { cell, end: text.length }
}

/** Reads the cell that starts at `i`. `end` is the index of the tab or the line end after it. */
function readCell(text: string, i: number): { cell: string; end: number } {
  let { cell, end } = text[i] === '"' ? readQuoted(text, i) : { cell: '', end: i }
  for (; end < text.length; end++) {
    const c = text[end]!
    if (c === '\t' || isLineEnd(c)) break
    cell += c
  }
  return { cell, end }
}

/** The rows of TSV text, each a list of cell texts. */
export function parseTsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  for (let i = 0; ; i++) {
    const { cell, end } = readCell(text, i)
    i = end
    if (end >= text.length) {
      if (cell !== '' || row.length > 0) rows.push([...row, cell])
      return rows
    }
    row.push(cell)
    if (isLineEnd(text[end])) {
      rows.push(row)
      row = []
      if (text[end] === '\r' && text[end + 1] === '\n') i++
    }
  }
}
