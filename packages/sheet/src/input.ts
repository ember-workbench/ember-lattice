// Typed text to a cell value, for the model and the surface.
import type { CellValue } from '@ember-lattice/formula'

function parseValue(text: string): CellValue {
  const trimmed = text.trim()
  const n = Number(trimmed)
  if (trimmed !== '' && Number.isFinite(n)) return n
  const upper = text.toUpperCase()
  return upper === 'TRUE' || upper === 'FALSE' ? upper === 'TRUE' : text
}

/** Reads typed text: a formula, a number, a boolean or text. */
export function parseInput(text: string): { value?: CellValue; formula?: string } {
  if (text === '') return {}
  if (text.startsWith('=') && text.length > 1) return { formula: text }
  return { value: parseValue(text) }
}

/** The `setCell` op of typed text at a cell. `toStored` gives the stored form of a formula. */
export function setCellOp<T>(
  at: T,
  input: { value?: CellValue; formula?: string },
  toStored: (formula: string) => string,
) {
  const formula = input.formula && toStored(input.formula)
  return formula
    ? { type: 'setCell' as const, ...at, formula }
    : { type: 'setCell' as const, ...at, value: input.value ?? null }
}
