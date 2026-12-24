// Number formats in Excel format-code syntax (plan 8.2): a parser and a formatter. Separators
// and month and day names come from `Intl` for the locale. Dates are Excel serials in the 1900
// system, computed in UTC, with Excel's leap-year bug (serial 60 is 1900-02-29).
//
// shortcut: no fractions (`# ?/?`), no `[$-409]` locale codes, no fill (`*x`) width; add them
// when import from XLSX needs them.
import { isBoolean, isNumber, isString } from '@sindresorhus/is'
import type { CellValue } from '@ember-lattice/formula'

type DatePart = 'y' | 'M' | 'd' | 'h' | 'm' | 's' | 'ampm' | 'eh' | 'em' | 'es'

type Token =
  | { t: 'lit'; v: string }
  | { t: 'text' }
  | { t: 'general' }
  | { t: 'num'; pattern: string; exp?: { sign: boolean; digits: number } }
  | { t: 'date'; part: DatePart; len: number; ampm?: string }

interface Section {
  tokens: Token[]
  color?: string
  cond?: { op: string; value: number }
  percent: boolean
}

export interface Formatted {
  text: string
  color?: string
}

const COLORS = ['black', 'blue', 'cyan', 'green', 'magenta', 'red', 'white', 'yellow']

function splitSections(code: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote = false
  let bracket = false
  for (let i = 0; i < code.length; i++) {
    const ch = code[i]!
    if (ch === '\\' && !quote) {
      cur += ch + (code[++i] ?? '')
      continue
    }
    if (ch === '"') quote = !quote
    else if (!quote && ch === '[') bracket = true
    else if (!quote && ch === ']') bracket = false
    else if (!quote && !bracket && ch === ';') {
      out.push(cur)
      cur = ''
      continue
    }
    cur += ch
  }
  out.push(cur)
  return out
}

function parseSection(src: string): Section {
  const section: Section = { tokens: [], percent: false }
  const tokens = section.tokens
  const lit = (v: string) => {
    const last = tokens[tokens.length - 1]
    if (last?.t === 'lit') last.v += v
    else tokens.push({ t: 'lit', v })
  }
  let i = 0
  while (i < src.length) {
    const ch = src[i]!
    const rest = src.slice(i)
    if (ch === '"') {
      const end = src.indexOf('"', i + 1)
      const stop = end < 0 ? src.length : end
      lit(src.slice(i + 1, stop))
      i = stop + 1
    } else if (ch === '\\') {
      lit(src[i + 1] ?? '')
      i += 2
    } else if (ch === '_') {
      lit(' ')
      i += 2
    } else if (ch === '*') {
      i += 2
    } else if (ch === '[') {
      const end = src.indexOf(']', i)
      const inner = src.slice(i + 1, end < 0 ? src.length : end)
      i = end < 0 ? src.length : end + 1
      const lower = inner.toLowerCase()
      const cond = /^(<=|>=|<>|<|>|=)\s*(-?[\d.]+)$/.exec(inner)
      if (COLORS.includes(lower)) section.color = lower
      else if (cond) section.cond = { op: cond[1]!, value: Number(cond[2]) }
      else if (/^(h+|m+|s+)$/.test(lower)) {
        tokens.push({ t: 'date', part: `e${lower[0]}` as DatePart, len: lower.length })
      } else if (inner.startsWith('$')) lit(inner.slice(1).split('-')[0]!)
    } else if (/^general/i.test(rest)) {
      tokens.push({ t: 'general' })
      i += 7
    } else if (/^(am\/pm|a\/p)/i.test(rest)) {
      const len = /^am\/pm/i.test(rest) ? 5 : 3
      tokens.push({ t: 'date', part: 'ampm', len, ampm: rest.slice(0, len) })
      i += len
    } else if (/[ymdhs]/i.test(ch)) {
      let j = i
      while (src[j]?.toLowerCase() === ch.toLowerCase()) j++
      const part = ch.toLowerCase() === 'm' ? 'M' : (ch.toLowerCase() as DatePart)
      tokens.push({ t: 'date', part, len: j - i })
      i = j
    } else if (ch === '@') {
      tokens.push({ t: 'text' })
      i++
    } else if (ch === '%') {
      section.percent = true
      lit('%')
      i++
    } else if (/[0#?.,]/.test(ch)) {
      const m = /^[0#?.,]+/.exec(rest)![0]
      i += m.length
      if (!/[0#?]/.test(m)) {
        lit(m)
        continue
      }
      const exp = /^[eE]([+-])(0+)/.exec(src.slice(i))
      if (exp) i += exp[0].length
      tokens.push({
        t: 'num',
        pattern: m,
        ...(exp ? { exp: { sign: exp[1] === '+', digits: exp[2]!.length } } : {}),
      })
    } else {
      lit(ch)
      i++
    }
  }
  // `m` is minutes after an hour or before a second, else it is the month.
  const dates = tokens.filter(t => t.t === 'date')
  dates.forEach((tok, k) => {
    if (tok.part !== 'M' || tok.len > 2) return
    const prev = dates[k - 1]?.part
    const next = dates[k + 1]?.part
    if (prev === 'h' || prev === 'eh' || next === 's' || next === 'es') tok.part = 'm'
  })
  return section
}

const cache = new Map<string, Section[]>()

/** Parses a format code into its sections. The result is cached for each code. */
export function parseFormat(code: string): Section[] {
  let sections = cache.get(code)
  if (!sections) cache.set(code, (sections = splitSections(code).map(parseSection)))
  return sections
}

const locales = new Map<string, { group: string; decimal: string }>()

function separators(locale: string) {
  let sep = locales.get(locale)
  if (!sep) {
    const parts = new Intl.NumberFormat(locale).formatToParts(1234567.5)
    sep = {
      group: parts.find(p => p.type === 'group')?.value ?? ',',
      decimal: parts.find(p => p.type === 'decimal')?.value ?? '.',
    }
    locales.set(locale, sep)
  }
  return sep
}

/** Rounds a value of 0 or more half away from zero, without the `toFixed` binary error. */
function round(v: number, digits: number): number {
  const f = 10 ** digits
  return Math.round(Number((v * f).toPrecision(15))) / f
}

function groupDigits(int: string, group: string): string {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, group)
}

function formatNum(v: number, tok: Extract<Token, { t: 'num' }>, locale: string): string {
  const sep = separators(locale)
  const [intPat = '', fracPat = ''] = tok.pattern.split('.')
  const hasDot = tok.pattern.includes('.')
  const scale = /,+$/.exec(intPat)?.[0].length ?? 0
  const intPlaces = intPat.replace(/,+$/, '')
  const thousands = intPlaces.includes(',')
  const minInt = (intPlaces.match(/0/g) ?? []).length
  const fracMax = (fracPat.match(/[0#?]/g) ?? []).length
  const fracMin = fracPat.replace(/[#]+$/, '').length
  v = v / 1000 ** scale
  let exponent = ''
  if (tok.exp) {
    const intDigits = Math.max(1, (intPlaces.match(/[0#?]/g) ?? []).length)
    let e = v === 0 ? 0 : Math.floor(Math.log10(v)) - (intDigits - 1)
    let mant = round(v / 10 ** e, fracMax)
    if (mant >= 10 ** intDigits) {
      e += 1
      mant = round(v / 10 ** e, fracMax)
    }
    v = mant
    const sign = e < 0 ? '-' : tok.exp.sign ? '+' : ''
    exponent = `E${sign}${String(Math.abs(e)).padStart(tok.exp.digits, '0')}`
  }
  const [rawInt, rawFrac = ''] = round(v, fracMax).toFixed(fracMax).split('.')
  let int = rawInt === '0' ? '' : rawInt!
  int = int.padStart(minInt, '0')
  if (thousands) int = groupDigits(int, sep.group)
  let frac = rawFrac
  while (frac.length > fracMin && frac.endsWith('0')) frac = frac.slice(0, -1)
  frac = frac.padEnd(fracMin, '0')
  return int + (hasDot ? sep.decimal + frac : '') + exponent
}

function formatGeneral(v: number, locale: string): string {
  const abs = Math.abs(v)
  if (abs !== 0 && (abs >= 1e11 || abs < 1e-9)) {
    const [m, e] = v.toExponential(5).split('e')
    const mant = m!.replace(/\.?0+$/, '')
    const exp = Number(e)
    return `${mant}E${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`.replace(
      '.',
      separators(locale).decimal,
    )
  }
  const intLen = String(Math.floor(abs)).length
  const digits = Math.max(0, 10 - intLen)
  const fixed = round(abs, digits).toFixed(digits)
  // Only zeros after the point go: `1200` has no point.
  const text = digits === 0 ? fixed : fixed.replace(/\.?0+$/, '')
  return (v < 0 ? '-' : '') + text.replace('.', separators(locale).decimal)
}

const DAY_MS = 86_400_000

/** Splits an Excel serial (1900 system) into UTC date and time parts. */
function serialParts(serial: number) {
  let day = Math.floor(serial)
  let seconds = Math.round((serial - day) * 86400)
  if (seconds >= 86400) {
    day += 1
    seconds -= 86400
  }
  let date: Date
  let leap = false
  if (day === 60) {
    leap = true
    date = new Date(Date.UTC(1900, 1, 28))
  } else date = new Date(Date.UTC(1899, 11, day < 60 ? 31 : 30) + day * DAY_MS)
  return {
    y: date.getUTCFullYear(),
    M: date.getUTCMonth(),
    d: leap ? 29 : date.getUTCDate(),
    // 1900-02-29 is a Wednesday in Excel.
    weekday: leap ? 3 : date.getUTCDay(),
    h: Math.floor(seconds / 3600),
    m: Math.floor(seconds / 60) % 60,
    s: seconds % 60,
    // Rounded as `seconds` is: 13 minutes is 779.9999999 s in binary.
    totalSeconds: Math.round(serial * 86400),
  }
}

const names = new Map<string, string>()

function name(locale: string, option: Intl.DateTimeFormatOptions, date: Date): string {
  const key = `${locale}|${JSON.stringify(option)}|${date.getTime()}`
  let out = names.get(key)
  if (out === undefined) {
    out = new Intl.DateTimeFormat(locale, { ...option, timeZone: 'UTC' }).format(date)
    names.set(key, out)
  }
  return out
}

function formatDate(serial: number, section: Section, locale: string): string {
  const p = serialParts(serial)
  const twelve = section.tokens.some(t => t.t === 'date' && t.part === 'ampm')
  const pad = (n: number, len: number) => String(n).padStart(len >= 2 ? 2 : 1, '0')
  const monthDate = new Date(Date.UTC(2001, p.M, 1))
  // 2001-01-07 is a Sunday, so day `weekday` of that week has the right name.
  const dayDate = new Date(Date.UTC(2001, 0, 7 + p.weekday))
  return section.tokens
    .map(tok => {
      if (tok.t === 'lit') return tok.v
      if (tok.t !== 'date') return ''
      const len = tok.len
      switch (tok.part) {
        case 'y':
          return len <= 2 ? pad(p.y % 100, 2) : String(p.y)
        case 'M':
          if (len <= 2) return pad(p.M + 1, len)
          if (len === 3) return name(locale, { month: 'short' }, monthDate)
          if (len === 4) return name(locale, { month: 'long' }, monthDate)
          return name(locale, { month: 'narrow' }, monthDate)
        case 'd':
          if (len <= 2) return pad(p.d, len)
          return name(locale, { weekday: len === 3 ? 'short' : 'long' }, dayDate)
        case 'h':
          return pad(twelve ? p.h % 12 || 12 : p.h, len)
        case 'm':
          return pad(p.m, len)
        case 's':
          return pad(p.s, len)
        case 'ampm': {
          const pm = p.h >= 12
          return tok.ampm!.length > 3 ? (pm ? 'PM' : 'AM') : pm ? 'P' : 'A'
        }
        case 'eh':
          return pad(Math.floor(p.totalSeconds / 3600), len)
        case 'em':
          return pad(Math.floor(p.totalSeconds / 60), len)
        case 'es':
          return pad(Math.floor(p.totalSeconds), len)
      }
    })
    .join('')
}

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

function pickSection(sections: Section[], v: number): { section: Section; abs: boolean } {
  const numeric = sections.filter(s => !s.tokens.some(t => t.t === 'text'))
  if (sections.some(s => s.cond)) {
    const hit = sections.find(s => s.cond && matches(s.cond, v))
    return { section: hit ?? numeric.find(s => !s.cond) ?? sections[0]!, abs: false }
  }
  if (v < 0 && numeric.length >= 2) return { section: numeric[1]!, abs: true }
  if (v === 0 && numeric.length >= 3) return { section: numeric[2]!, abs: true }
  return { section: numeric[0] ?? sections[0]!, abs: false }
}

/** Formats a cell value with an Excel format code. */
export function formatValue(
  value: CellValue | undefined,
  code = 'General',
  locale = 'en-US',
): Formatted {
  if (value === null || value === undefined) return { text: '' }
  if (isBoolean(value)) return { text: value ? 'TRUE' : 'FALSE' }
  if (!isNumber(value) && !isString(value)) return { text: value.error }
  const sections = parseFormat(code)
  if (isString(value)) {
    const section = sections[3] ?? sections.find(s => s.tokens.some(t => t.t === 'text'))
    if (!section) return { text: value }
    const text = section.tokens
      .map(t => (t.t === 'lit' ? t.v : t.t === 'text' ? value : ''))
      .join('')
    return section.color ? { text, color: section.color } : { text }
  }
  const { section, abs } = pickSection(sections, value)
  let v = abs ? Math.abs(value) : value
  let text: string
  if (section.tokens.some(t => t.t === 'date')) text = formatDate(v, section, locale)
  else {
    const negative = v < 0
    v = Math.abs(v) * (section.percent ? 100 : 1)
    let shown = false
    text = section.tokens
      .map(tok => {
        if (tok.t === 'lit') return tok.v
        // A section with only `@` shows a number as General does.
        if (tok.t === 'general' || tok.t === 'text') {
          shown = true
          return formatGeneral(v, locale)
        }
        if (tok.t === 'num' && !shown) {
          shown = true
          return formatNum(v, tok, locale)
        }
        return ''
      })
      .join('')
    if (negative) text = `-${text}`
    if (section.tokens.length === 0) text = formatGeneral(negative ? -v : v, locale)
  }
  return section.color ? { text, color: section.color } : { text }
}
