// What the user types at the caret of a formula: a function name, or the arguments of a call.
// Also the edits of the mouse: a ref or a function goes in at the caret.
import { printA1, scanFormula } from '@ember-lattice/formula'
import type { A1Ref } from '@ember-lattice/formula'

/** A complete string, or a complete sheet name in quotes. */
const QUOTED = /"(?:[^"]|"")*"|'(?:[^']|'')*'/g

/**
 * The text before the caret, or null in plain text, in a string and in a sheet name. A string has
 * the same length in the result, and no character that has a meaning in a formula.
 */
function codeBefore(text: string, caret: number): string | null {
  if (!text.startsWith('=')) return null
  const code = text.slice(0, caret).replace(QUOTED, quoted => '_'.repeat(quoted.length))
  return /["']/.test(code) ? null : code
}

/** The function name that the user types at the caret, for example `SU` in `=1+SU`. */
export function nameAt(text: string, caret: number): string | null {
  const before = codeBefore(text, caret)
  if (before === null) return null
  return /(?:^=|[^A-Za-z0-9_.$!:])([A-Za-z][A-Za-z0-9.]*)$/.exec(before)?.[1] ?? null
}

/** The position of the innermost bracket that is open at the end of the text, or -1. */
function openBracket(text: string): number {
  let depth = 0
  for (let i = text.length - 1; i >= 0; i--) {
    if (text[i] === ')') depth++
    else if (text[i] === '(' && depth-- === 0) return i
  }
  return -1
}

/** The name of the innermost open call at the caret, for example `IF` in `=IF(A1>2, `. */
export function callAt(text: string, caret: number): string | null {
  const before = codeBefore(text, caret)
  if (before === null) return null
  const open = openBracket(before)
  if (open < 0) return null
  // The look-behind lets a try start only at the start of a word: a long word is then linear.
  return /(?<![A-Za-z0-9.])[A-Za-z][A-Za-z0-9.]*$/.exec(before.slice(0, open))?.[0] ?? null
}

/** The text of a formula field, and the ends of its selection (the caret when they are equal). */
export interface FieldText {
  text: string
  start: number
  end: number
}

/** The text before a place where a value can go: an operator, a separator or an open bracket. */
const VALUE_AFTER = /[=(,;:+\-*/^&<>]\s*$/

/** True when a ref can go in place of `start` to `end`. */
export function canPoint(text: string, start: number, end: number): boolean {
  const before = codeBefore(text, start)
  if (before === null) return false
  return VALUE_AFTER.test(before) && /^\s*(?:$|[),;:+\-*/^&<>=])/.test(text.slice(end))
}

/** Adds the closing brackets that a formula does not have. A string with no end stays as it is. */
export function closeBrackets(text: string): string {
  if (!text.startsWith('=')) return text
  const code = text.replace(QUOTED, '')
  if (code.includes('"')) return text
  let open = 0
  for (const ch of code) {
    if (ch === '(') open++
    else if (ch === ')') open = Math.max(0, open - 1)
  }
  return text + ')'.repeat(open)
}

/** The 0-based indices of a cell. */
export interface CellAt {
  row: number
  col: number
}

/** The A1 ref of a drag between two cells, in any direction: `B2`, or `B2:B4`. */
export function pointRef(from: CellAt, to: CellAt): string {
  const part = (row: number, col: number) => ({ row, col, rowAbs: false, colAbs: false })
  const start = part(Math.min(from.row, to.row), Math.min(from.col, to.col))
  const end = part(Math.max(from.row, to.row), Math.max(from.col, to.col))
  const isCell = start.row === end.row && start.col === end.col
  return printA1(isCell ? { start } : { start, end })
}

/**
 * Puts `NAME(` at the caret, for the function menu. It replaces the start of the same name, and
 * adds a `+` where no value can go. A text that is not a formula becomes `=NAME(`.
 */
export function functionAt(field: FieldText, name: string): FieldText {
  const { text } = field
  if (!text.startsWith('=')) return caretAfter(`=${name}(`, '')
  // In a string, or before the `=`: the function goes at the end.
  const outside = codeBefore(text, field.start)
  const [start, end] = outside ? [field.start, field.end] : [text.length, text.length]
  const typed = nameAt(text, start)
  if (typed !== null && name.startsWith(typed.toUpperCase())) {
    return caretAfter(`${text.slice(0, start - typed.length)}${name}(`, text.slice(end))
  }
  const join = VALUE_AFTER.test(text.slice(0, start)) ? '' : '+'
  return caretAfter(`${text.slice(0, start)}${join}${name}(`, text.slice(end))
}

/** A field with the caret between two texts. */
export function caretAfter(before: string, after: string): FieldText {
  return { text: before + after, start: before.length, end: before.length }
}

/** The number of ref colors in the theme (`--lt-sheet-ref-1` and more). */
const REF_COLORS = 4

/** A part of the text in a formula field. A ref has its color, from 1. */
export interface RefToken {
  text: string
  start: number
  color?: number
  ref?: A1Ref
}

/** Splits the text of a field into refs and other text. The same cells have the same color. */
export function refTokens(text: string): RefToken[] {
  if (!text.startsWith('=')) return [{ text, start: 0 }]
  const seen = new Map<string, number>()
  let start = 0
  return scanFormula(text).map(token => {
    const out: RefToken = { text: token.text, start }
    start += token.text.length
    if (token.kind === 'text') return out
    const cells = token.text.replaceAll('$', '').toUpperCase()
    if (!seen.has(cells)) seen.set(cells, (seen.size % REF_COLORS) + 1)
    return { ...out, color: seen.get(cells)!, ref: token.ref }
  })
}
