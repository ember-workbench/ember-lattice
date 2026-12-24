// The conditional formats of a cell: styles, a color scale fill and a data bar.
import { isNumber, isString } from '@sindresorhus/is'
import { scanStored } from '@ember-lattice/formula'
import type { CellStyle, CellValue, IdRef } from '@ember-lattice/formula'
import { formulaAt } from './relative.ts'
import type { Sheet } from './sheet.ts'
import type { Area, ConditionalResult, ConditionalRule } from './types.ts'
import type { Workbook } from './workbook.ts'

/** The most cells of one range that a formula rule reads for tracking. */
const READ_LIMIT = 1000

type ScaleRule = Extract<ConditionalRule, { kind: 'colorScale' | 'dataBar' }>
type StyleRule = Extract<ConditionalRule, { style: CellStyle }>

const isScale = (rule: ConditionalRule): rule is ScaleRule =>
  rule.kind === 'colorScale' || rule.kind === 'dataBar'

function mix(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16)
  return (
    '#' +
    [0, 1, 2]
      .map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t))
      .map(v => v.toString(16).padStart(2, '0'))
      .join('')
  )
}

/** Where a value is between the minimum and the maximum of the rule range, from 0 to 1. */
function position(sheet: Sheet, rule: ConditionalRule, value: number): number {
  const values = [...sheet.cellsOf(rule.range)]
    .map(([r, c]) => sheet.cell(r, c)?.computed)
    .filter(isNumber)
  // Not `Math.min(...values)`: a large range has more values than a call can have arguments.
  const min = values.reduce((a, b) => Math.min(a, b))
  const max = values.reduce((a, b) => Math.max(a, b))
  return max === min ? 1 : (value - min) / (max - min)
}

function scale(sheet: Sheet, rule: ScaleRule, value: number): ConditionalResult {
  const t = position(sheet, rule, value)
  if (rule.kind === 'dataBar') return { bar: { length: t, color: rule.color } }
  if (!rule.mid) return { fill: mix(rule.min, rule.max, t) }
  const fill = t < 0.5 ? mix(rule.min, rule.mid, t * 2) : mix(rule.mid, rule.max, t * 2 - 1)
  return { fill }
}

/** The cells of a ref. A ref to whole columns or rows has no row or no column. */
function areaOf({ rows, cols }: Sheet, { start, end = start }: IdRef): Area {
  const at = (row: string | undefined, col: string | undefined) => ({
    row: row ?? '',
    col: col ?? '',
  })
  return {
    start: at(start.row ?? rows[0], start.col ?? cols[0]),
    end: at(end.row ?? rows.at(-1), end.col ?? cols.at(-1)),
  }
}

/**
 * Reads the cells of a formula, so a tracked reader runs again when one of them changes.
 * shortcut: only the first `READ_LIMIT` cells of a range. Each visible cell reads its own refs.
 */
function readRefs(book: Workbook, sheet: Sheet, formula: string) {
  for (const token of scanStored(formula)) {
    if (token.kind !== 'ref') continue
    const target = book.sheets.find(s => s.id === (token.ref.sheet ?? sheet.id))
    if (target) readArea(target, areaOf(target, token.ref))
  }
}

function readArea(sheet: Sheet, area: Area) {
  let left = READ_LIMIT
  for (const [row, col] of sheet.cellsOf(area)) {
    if (left-- === 0) return
    void sheet.cell(row, col)?.computed
  }
}

const COMPARE = new Map<unknown, (a: number | string, b: number | string) => boolean>([
  ['>', (a, b) => a > b],
  ['<', (a, b) => a < b],
  ['>=', (a, b) => a >= b],
  ['<=', (a, b) => a <= b],
  ['=', (a, b) => a === b],
  ['<>', (a, b) => a !== b],
])

/** True when a value rule or a `between` rule takes the value. */
function valueMatches(
  rule: Exclude<StyleRule, { kind: 'formula' }>,
  value: CellValue | undefined,
): boolean {
  if (!isNumber(value) && !isString(value)) return false
  if (rule.kind === 'between') return isNumber(value) && value >= rule.min && value <= rule.max
  return COMPARE.get(rule.op)?.(value, rule.value) ?? false
}

export async function conditionalFormat(
  book: Workbook,
  sheet: Sheet,
  row: string,
  col: string,
): Promise<ConditionalResult> {
  const value = sheet.cell(row, col)?.computed
  const rules = sheet.rules.filter(rule => sheet.contains(rule.range, row, col))
  // All the tracked reads are before the first `await`: a read after it does not count.
  const checks = rules.map(rule => {
    if (rule.kind !== 'formula') return { rule }
    const formula = formulaAt(sheet, rule.range, rule.formula, row, col, book.refs())
    readRefs(book, sheet, formula)
    return { rule, formula }
  })
  const out: ConditionalResult = {}
  for (const { rule, formula } of checks) {
    if (isScale(rule)) {
      if (isNumber(value)) Object.assign(out, scale(sheet, rule, value))
      continue
    }
    const matches =
      rule.kind === 'formula'
        ? (await book.engine.evaluate(sheet.id, formula!)) === true
        : valueMatches(rule, value)
    if (matches) out.style = { ...out.style, ...rule.style }
  }
  return out
}
