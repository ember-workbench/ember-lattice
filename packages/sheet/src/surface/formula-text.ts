// What the user types at the caret of a formula: a function name, or the arguments of a call.

/** The text before the caret outside string literals, or null inside a string or in plain text. */
function codeBefore(text: string, caret: number): string | null {
  if (!text.startsWith('=')) return null
  const before = text.slice(0, caret)
  return (before.match(/"/g)?.length ?? 0) % 2 === 0 ? before : null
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
  return /([A-Za-z][A-Za-z0-9.]*)$/.exec(before.slice(0, open))?.[1] ?? null
}
