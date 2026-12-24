// The data validation of a cell value.
import { isBoolean, isNumber, isString } from '@sindresorhus/is'
import { printStored, scanStored } from '@ember-lattice/formula'
import type { CellValue, IdRef } from '@ember-lattice/formula'
import type { LatticeLocale } from '@ember-lattice/core'
import { parseInput } from './input.ts'
import { formulaAt } from './relative.ts'
import type { Sheet } from './sheet.ts'
import type { InputResult, Validation } from './types.ts'
import type { Workbook } from './workbook.ts'

interface CellAt {
  sheet: Sheet
  row: string
  col: string
}

/** The value as text of a formula. */
function literal(value: CellValue): string {
  if (isNumber(value)) return String(value)
  if (isBoolean(value)) return value ? 'TRUE' : 'FALSE'
  if (isString(value)) return `"${value.replace(/"/g, '""')}"`
  return value === null ? '""' : value.error
}

const isRefTo = ({ sheet, row, col }: CellAt, ref: IdRef) =>
  !ref.end && (ref.sheet ?? sheet.id) === sheet.id && ref.start.row === row && ref.start.col === col

/** True when the formula gives TRUE with the new value in place of a ref to the cell. */
async function formulaAccepts(
  book: Workbook,
  at: CellAt,
  validation: Validation,
  formula: string,
  value: CellValue,
): Promise<boolean> {
  const { sheet, row, col } = at
  const text = scanStored(formulaAt(sheet, validation.range, formula, row, col, book.refs()))
    .map(t => {
      if (t.kind === 'text') return t.text
      return isRefTo(at, t.ref) ? literal(value) : printStored(t.ref)
    })
    .join('')
  return (await book.engine.evaluate(sheet.id, text)) === true
}

const inRange = (
  value: number,
  { min = -Infinity, max = Infinity }: { min?: number; max?: number },
) => value >= min && value <= max

async function accepts(book: Workbook, at: CellAt, v: Validation, value: CellValue) {
  const rule = v.rule
  switch (rule.kind) {
    case 'list':
      // The typed option `TRUE` is the value `true`, and `1.0` is 1.
      return rule.values.some(o => o === String(value) || parseInput(o).value === value)
    case 'range':
      return isNumber(value) && inRange(value, rule)
    default:
      return formulaAccepts(book, at, v, rule.formula, value)
  }
}

function defaultNote({ rule }: Validation, l: LatticeLocale): string {
  if (rule.kind === 'list') return l.t('sheet.validation.oneOf', { values: rule.values.join(', ') })
  if (rule.kind === 'range') {
    return l.t('sheet.validation.range', { min: rule.min ?? '-∞', max: rule.max ?? '∞' })
  }
  return l.t('sheet.validation.invalid')
}

/** Checks a value against each validation of a cell. The first one that refuses gives the note. */
export async function validateCell(
  book: Workbook,
  at: CellAt,
  value: CellValue,
  locale: LatticeLocale,
): Promise<InputResult> {
  for (const validation of at.sheet.validations) {
    if (!at.sheet.contains(validation.range, at.row, at.col)) continue
    if (!(await accepts(book, at, validation, value))) {
      return { ok: false, message: validation.message ?? defaultNote(validation, locale) }
    }
  }
  return { ok: true }
}
