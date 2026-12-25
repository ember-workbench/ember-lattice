import { NAME_PART, NAME_START, REF_SOURCE, refFromMatch } from './a1'
import type { A1Ref } from './a1'

export type Token<T> = { kind: 'text'; text: string } | { kind: 'ref'; text: string; ref: T }

const WORD = new RegExp(`[${NAME_PART}$]`)
// Before a stored ref, only these. A doc from an older version can have `Straß{{c5,r1}}`, and the
// servers read the ref in it.
const STORED_WORD = /[\w.$]/
const NAME = new RegExp(
  String.raw`(?<![${NAME_PART}$'!])[${NAME_START}\\][${NAME_PART}]*(?![${NAME_PART}!]|\s*\()`,
  'g',
)

/** The index after the string literal at `i`, or after the formula when the string has no end. */
function stringEnd(formula: string, i: number): number {
  let j = i + 1
  while (j < formula.length) {
    if (formula[j] !== '"') j++
    else if (formula[j + 1] === '"') j += 2
    else return j + 1
  }
  return j
}

/** The index after the name at `i`, so that `ABCD1` or `Tax2` is never read in part. */
function wordEnd(formula: string, i: number): number {
  let j = i + 1
  if (WORD.test(formula[i]!)) while (j < formula.length && WORD.test(formula[j]!)) j++
  return j
}

function isTokenStart(formula: string, i: number): boolean {
  if (i === 0) return formula[0] !== '"'
  const prev = formula[i - 1]!
  const word = formula[i] === '{' ? STORED_WORD : WORD
  return formula[i] !== '"' && !word.test(prev) && !"']}".includes(prev)
}

function readRef<T>(
  formula: string,
  i: number,
  pattern: RegExp,
  read: (m: RegExpExecArray) => T | undefined,
) {
  pattern.lastIndex = i
  const m = pattern.exec(formula)
  const ref = m ? read(m) : undefined
  return m && ref !== undefined ? { kind: 'ref' as const, text: m[0], ref } : undefined
}

/**
 * Splits a formula into text and ref tokens. The tokens join back to the input. Refs are found
 * only at a token start and never in a string literal. `read` turns a match of `pattern` into a
 * ref, or gives undefined when the match is not a ref (for example a column after XFD).
 */
export function scanWith<T>(
  formula: string,
  pattern: RegExp,
  read: (m: RegExpExecArray) => T | undefined,
): Token<T>[] {
  const tokens: Token<T>[] = []
  let text = ''
  let i = 0
  const flush = () => {
    if (text) tokens.push({ kind: 'text', text })
    text = ''
  }
  while (i < formula.length) {
    const ch = formula[i]!
    const token = isTokenStart(formula, i) ? readRef(formula, i, pattern, read) : undefined
    if (token) {
      flush()
      tokens.push(token)
      i += token.text.length
      continue
    }
    const end = ch === '"' ? stringEnd(formula, i) : wordEnd(formula, i)
    text += formula.slice(i, end)
    i = end
  }
  flush()
  return tokens
}

const A1_PATTERN = new RegExp(REF_SOURCE, 'y')

/** Splits an A1 formula into text and ref tokens (for the editor and for conversion). */
export function scanFormula(formula: string): Token<A1Ref>[] {
  return scanWith(formula, A1_PATTERN, refFromMatch)
}

/**
 * The names (named ranges, `LET` and `LAMBDA` names) in an A1 formula, for the editor. A name
 * is an identifier that is not a ref, not a function call and not `TRUE` or `FALSE`. Each name
 * shows once, in its first spelling (names do not care about case).
 */
export function formulaNames(formula: string): string[] {
  const seen = new Map<string, string>()
  for (const token of scanFormula(formula)) {
    if (token.kind === 'ref') continue
    const text = token.text.replace(/"(?:[^"]|"")*"?/g, '""')
    for (const m of text.matchAll(NAME)) {
      const key = m[0].toUpperCase()
      if (key !== 'TRUE' && key !== 'FALSE' && !seen.has(key)) seen.set(key, m[0])
    }
  }
  return [...seen.values()]
}
