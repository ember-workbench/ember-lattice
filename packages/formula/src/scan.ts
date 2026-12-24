import { NAME_PART, NAME_START, REF_SOURCE, refFromMatch } from './a1'
import type { A1Ref } from './a1'

export type Token<T> = { kind: 'text'; text: string } | { kind: 'ref'; text: string; ref: T }

const WORD = new RegExp(`[${NAME_PART}$]`)
const NAME = new RegExp(
  String.raw`(?<![${NAME_PART}$'!])[${NAME_START}\\][${NAME_PART}]*(?![${NAME_PART}!]|\s*\()`,
  'g',
)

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
    if (ch === '"') {
      let j = i + 1
      while (j < formula.length && !(formula[j] === '"' && formula[j + 1] !== '"')) {
        j += formula[j] === '"' ? 2 : 1
      }
      text += formula.slice(i, j + 1)
      i = j + 1
      continue
    }
    const prev = formula[i - 1] ?? ''
    if (!WORD.test(prev) && prev !== "'" && prev !== ']' && prev !== '}') {
      pattern.lastIndex = i
      const m = pattern.exec(formula)
      const ref = m ? read(m) : undefined
      if (m && ref !== undefined) {
        flush()
        tokens.push({ kind: 'ref', text: m[0], ref })
        i += m[0].length
        continue
      }
    }
    // Skip the rest of a name, so that `ABCD1` or `Tax2` is never read in part.
    let j = i + 1
    if (WORD.test(ch)) while (j < formula.length && WORD.test(formula[j]!)) j++
    text += formula.slice(i, j)
    i = j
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
