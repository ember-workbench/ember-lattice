// A1 refs for the editor and for import and export. Indices are 0-based.

export const MAX_ROWS = 1_048_576
export const MAX_COLS = 16_384

/** One end of a ref. A whole-column ref has no `row`; a whole-row ref has no `col`. */
export interface A1Part {
  row?: number
  col?: number
  rowAbs: boolean
  colAbs: boolean
}

/** A cell, a range, whole columns (`A:C`) or whole rows (`2:5`), on an optional sheet. */
export interface A1Ref {
  sheet?: string
  start: A1Part
  end?: A1Part
}

export function columnLabel(index: number): string {
  let label = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + ((n - 1) % 26)) + label
  }
  return label
}

/** The 0-based index of a column label, or -1 when it is not a column up to XFD. */
export function columnIndex(label: string): number {
  if (!/^[A-Za-z]{1,3}$/.test(label)) return -1
  let n = 0
  for (const ch of label.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64
  return n <= MAX_COLS ? n - 1 : -1
}

// The letters after ASCII that a name can have, as ranges for a character class. A `\p{L}` needs
// the `u` flag, and an app can compile `REF_SOURCE` with no flag.
const LETTERS = String.raw`\u00aa\u00b5\u00ba\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u1fff\u2c00-\u2dff\u3005-\ud7ff\uf900-\ufdff`
/** The first character of a sheet name or a defined name with no quotes, for a character class. */
export const NAME_START = `A-Za-z_${LETTERS}`
/** The other characters of a name with no quotes, for a character class. */
export const NAME_PART = String.raw`\w.${LETTERS}`

/** A sheet before `!`: group 1 is a name in quotes, and group 2 a name with no quotes. */
export const SHEET_SOURCE = String.raw`(?:'((?:[^']|'')+)'|([${NAME_START}][${NAME_PART}]*))!`
/** After a ref: not the rest of a name, a function call, a sheet or a table column. */
export const REF_END = String.raw`(?![${NAME_PART}(!\[])`
const CELL = String.raw`(\$?)([A-Za-z]{1,3})(\$?)(\d+)`
const COL = String.raw`(\$?)([A-Za-z]{1,3})`
const ROW = String.raw`(\$?)(\d+)`

/** The ref patterns. The scanner uses them with the `y` flag at each token start. */
export const REF_SOURCE =
  `(?:${SHEET_SOURCE})?(?:${CELL}(?::${CELL})?|${COL}:${COL}|${ROW}:${ROW})` + REF_END

const EXACT = new RegExp(`^${REF_SOURCE}$`)

function cellPart(abs1: string, col: string, abs2: string, row: string): A1Part | undefined {
  const c = columnIndex(col)
  const r = Number(row) - 1
  if (c < 0 || r < 0 || r >= MAX_ROWS) return undefined
  return { col: c, row: r, colAbs: abs1 === '$', rowAbs: abs2 === '$' }
}

type Ends = Pick<A1Ref, 'start' | 'end'>

/** `[abs1, col, abs2, row]` of the start, then of the end. The end has no `col` in a cell ref. */
function cellEnds(g: string[]): Ends | undefined {
  const start = cellPart(g[0]!, g[1]!, g[2]!, g[3]!)
  if (!start) return undefined
  if (!g[5]) return { start }
  const end = cellPart(g[4]!, g[5], g[6]!, g[7]!)
  return end && { start, end }
}

/** `[abs, col, abs, col]`: whole columns. */
function colEnds(g: string[]): Ends | undefined {
  const a = columnIndex(g[1]!)
  const b = columnIndex(g[3]!)
  if (a < 0 || b < 0) return undefined
  return {
    start: { col: a, colAbs: g[0] === '$', rowAbs: false },
    end: { col: b, colAbs: g[2] === '$', rowAbs: false },
  }
}

/** `[abs, row, abs, row]`: whole rows. */
function rowEnds(g: string[]): Ends | undefined {
  const a = Number(g[1]) - 1
  const b = Number(g[3]) - 1
  if (a < 0 || b < 0 || a >= MAX_ROWS || b >= MAX_ROWS) return undefined
  return {
    start: { row: a, rowAbs: g[0] === '$', colAbs: false },
    end: { row: b, rowAbs: g[2] === '$', colAbs: false },
  }
}

/** Reads a match of `REF_SOURCE`. Gives undefined when an index is out of the sheet. */
export function refFromMatch(m: RegExpExecArray | RegExpMatchArray): A1Ref | undefined {
  const g = m.slice(1).map(v => v ?? '')
  const sheet = g[0] ? g[0].replace(/''/g, "'") : g[1] || undefined
  const rest = g[11] ? colEnds(g.slice(10)) : rowEnds(g.slice(14))
  const ref: A1Ref | undefined = g[3] ? cellEnds(g.slice(2)) : rest
  if (ref && sheet !== undefined) ref.sheet = sheet
  return ref
}

export function parseA1(text: string): A1Ref | undefined {
  const m = EXACT.exec(text)
  return m ? refFromMatch(m) : undefined
}

export function quoteSheet(name: string): string {
  return /^[A-Za-z_][\w.]*$/.test(name) && !/^[A-Za-z]{1,3}\d+$|^R\d*C\d*$/i.test(name)
    ? name
    : `'${name.replace(/'/g, "''")}'`
}

function printPart(part: A1Part): string {
  const col = part.col === undefined ? '' : (part.colAbs ? '$' : '') + columnLabel(part.col)
  const row = part.row === undefined ? '' : (part.rowAbs ? '$' : '') + (part.row + 1)
  return col + row
}

export function printA1(ref: A1Ref): string {
  const sheet = ref.sheet === undefined ? '' : `${quoteSheet(ref.sheet)}!`
  return sheet + printPart(ref.start) + (ref.end ? `:${printPart(ref.end)}` : '')
}
