// Number formats in Excel format-code syntax (plan 8.2): a parser and a formatter. Separators
// and month and day names come from `Intl` for the locale. Dates are Excel serials in the 1900
// system, computed in UTC, with Excel's leap-year bug (serial 60 is 1900-02-29).
//
// shortcut: no fractions (`# ?/?`), no `[$-409]` locale codes, no fill (`*x`) width; add them
// when import from XLSX needs them.
import { isBoolean, isNumber, isString } from '@sindresorhus/is'
import type { CellValue } from '@ember-lattice/formula'
import { formatDate } from './date.ts'
import { formatGeneral, formatNum } from './number.ts'
import { parseFormat } from './parse.ts'
import type { Section, Token } from './parse.ts'

export { parseFormat } from './parse.ts'

export interface Formatted {
  text: string
  color?: string
}

const has = (section: Section, kind: Token['t']) => section.tokens.some(t => t.t === kind)

const matches = (cond: NonNullable<Section['cond']>, v: number) => {
  switch (cond.op) {
    case '<':
      return v < cond.value
    case '<=':
      return v <= cond.value
    case '>':
      return v > cond.value
    case '>=':
      return v >= cond.value
    case '=':
      return v === cond.value
    default:
      return v !== cond.value
  }
}

/** The section for a number. With `abs`, the section writes its own sign. */
function pickSection(sections: Section[], v: number): { section: Section; abs: boolean } {
  const numeric = sections.filter(s => !has(s, 'text'))
  if (sections.some(s => s.cond)) {
    const hit = sections.find(s => s.cond && matches(s.cond, v))
    return { section: hit ?? numeric.find(s => !s.cond) ?? sections[0]!, abs: false }
  }
  const index = signIndex(v)
  return index > 0 && numeric.length > index
    ? { section: numeric[index]!, abs: true }
    : { section: numeric[0] ?? sections[0]!, abs: false }
}

/** The position of the section for a positive number, a negative number and zero. */
function signIndex(v: number): 0 | 1 | 2 {
  if (v < 0) return 1
  return v === 0 ? 2 : 0
}

const colored = (text: string, { color }: Section): Formatted =>
  color ? { text, color } : { text }

function formatText(value: string, sections: Section[]): Formatted {
  const section = sections[3] ?? sections.find(s => has(s, 'text'))
  if (!section) return { text: value }
  const textOf = (token: Token) => {
    if (token.t === 'lit') return token.v
    return token.t === 'text' ? value : ''
  }
  return colored(section.tokens.map(textOf).join(''), section)
}

/** The number in its section. Only the first number token of a section shows the number. */
function numberText(value: number, section: Section, locale: string): string {
  if (section.tokens.length === 0) return formatGeneral(value, locale)
  const v = Math.abs(value) * (section.percent ? 100 : 1)
  let shown = false
  const textOf = (token: Token): string => {
    switch (token.t) {
      case 'lit':
        return token.v
      // A section with only `@` shows a number as General does.
      case 'general':
      case 'text':
        shown = true
        return formatGeneral(v, locale)
      case 'num': {
        const first = !shown
        shown = true
        return first ? formatNum(v, token, locale) : ''
      }
      default:
        return ''
    }
  }
  const text = section.tokens.map(textOf).join('')
  return value < 0 ? `-${text}` : text
}

/** Formats a cell value with an Excel format code. */
export function formatValue(
  value: CellValue | undefined,
  code = 'General',
  locale = 'en-US',
): Formatted {
  if (value === null || value === undefined) return { text: '' }
  if (isBoolean(value)) return { text: value ? 'TRUE' : 'FALSE' }
  if (isString(value)) return formatText(value, parseFormat(code))
  if (!isNumber(value)) return { text: value.error }
  const { section, abs } = pickSection(parseFormat(code), value)
  const v = abs ? Math.abs(value) : value
  const text = has(section, 'date')
    ? formatDate(v, section, locale)
    : numberText(v, section, locale)
  return colored(text, section)
}
