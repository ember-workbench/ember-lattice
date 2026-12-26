// R1C1 text for the editor: relative refs are offsets from a base cell (0-based indices).
import { MAX_COLS, MAX_ROWS, printA1, quoteSheet, REF_END, SHEET_SOURCE } from './a1'
import type { A1Part, A1Ref } from './a1'
import { scanFormula, scanWith } from './scan'

export interface CellIndex {
  row: number
  col: number
}

function axis(letter: 'R' | 'C', abs: boolean, value: number, base: number): string {
  if (abs) return `${letter}${value + 1}`
  const offset = value - base
  return offset === 0 ? letter : `${letter}[${offset}]`
}

function partR1C1(part: A1Part, base: CellIndex): string {
  const r = part.row === undefined ? '' : axis('R', part.rowAbs, part.row, base.row)
  const c = part.col === undefined ? '' : axis('C', part.colAbs, part.col, base.col)
  return r + c
}

/** Converts the A1 refs of a formula to R1C1, relative to the cell at `base`. */
export function toR1C1(formula: string, base: CellIndex): string {
  return scanFormula(formula)
    .map(token => {
      if (token.kind === 'text') return token.text
      const { sheet, start, end } = token.ref
      const prefix = sheet === undefined ? '' : `${quoteSheet(sheet)}!`
      return prefix + partR1C1(start, base) + (end ? `:${partR1C1(end, base)}` : '')
    })
    .join('')
}

const AXIS = (l: string) => String.raw`${l}(?:\[(-?\d+)\]|(\d+))?`
const PART = `(?:${AXIS('R')}${AXIS('C')}|${AXIS('R')}(?![\\w.])|${AXIS('C')})`
const R1C1 = new RegExp(`(?:${SHEET_SOURCE})?${PART}(?::${PART})?${REF_END}`, 'y')

// Groups in one PART: [rRel, rAbs, cRel, cAbs] (cell), [rRel, rAbs] (row), [cRel, cAbs] (col).
const PART_GROUPS = 8

function readValue(rel: string | undefined, abs: string | undefined, base: number) {
  if (abs !== undefined) return { value: Number(abs) - 1, abs: true }
  return { value: base + Number(rel ?? 0), abs: false }
}

function readPart(g: (string | undefined)[], base: CellIndex): A1Part | undefined {
  const part: A1Part = { rowAbs: false, colAbs: false }
  const setRow = (rel?: string, abs?: string) => {
    const v = readValue(rel, abs, base.row)
    part.row = v.value
    part.rowAbs = v.abs
  }
  const setCol = (rel?: string, abs?: string) => {
    const v = readValue(rel, abs, base.col)
    part.col = v.value
    part.colAbs = v.abs
  }
  if (g[8] === 'cell') {
    setRow(g[0], g[1])
    setCol(g[2], g[3])
  } else if (g[8] === 'row') setRow(g[4], g[5])
  else setCol(g[6], g[7])
  const bad = (v: number | undefined, max: number) => v !== undefined && (v < 0 || v >= max)
  return bad(part.row, MAX_ROWS) || bad(part.col, MAX_COLS) ? undefined : part
}

// Which branch of PART matched: the text decides, since a bare `R` or `C` has no groups.
function kind(text: string): 'cell' | 'row' | 'col' {
  if (/^R(\[-?\d+\]|\d+)?C/.test(text)) return 'cell'
  return text.startsWith('R') ? 'row' : 'col'
}

/** The ends of a ref, or undefined when one is outside the sheet. */
function readEnds(m: RegExpExecArray, texts: string[], base: CellIndex): A1Ref | undefined {
  const [first, second] = texts
  const startKind = kind(first!)
  const start = readPart([...m.slice(3, 3 + PART_GROUPS), startKind], base)
  if (!start) return undefined
  if (second === undefined) {
    // A lone `R2` or `C3` is a whole row or column: A1 writes it as `2:2` or `C:C`.
    return startKind === 'cell' ? { start } : { start, end: start }
  }
  const end = readPart([...m.slice(3 + PART_GROUPS, 3 + 2 * PART_GROUPS), kind(second)], base)
  return end && { start, end }
}

/** Converts the R1C1 refs of a formula to A1, relative to the cell at `base`. */
export function fromR1C1(formula: string, base: CellIndex): string {
  return scanWith(formula, R1C1, m => {
    const sheet = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2]
    const body = m[0].slice(m[0].lastIndexOf('!') + 1)
    const ref = readEnds(m, body.split(':'), base)
    if (ref && sheet !== undefined) ref.sheet = sheet
    return ref ? printA1(ref) : '#REF!'
  })
    .map(token => (token.kind === 'ref' ? token.ref : token.text))
    .join('')
}
