import type { Percent } from '@millwork-ts/core'
import {
  booleanIsh,
  decimal,
  Decimal,
  email,
  money,
  Money,
  parseWith,
  percent,
  url,
  type Codec,
} from '@millwork-ts/core'
import {
  isBigint,
  isBoolean,
  isDate,
  isNullOrUndefined,
  isNumber,
  isString,
  isUrlInstance,
} from '@sindresorhus/is'
import type { ColumnType, FilterOp } from './column-type'

const TEXT_OPS: readonly FilterOp[] = [
  'contains',
  'eq',
  'ne',
  'startsWith',
  'endsWith',
  'in',
  'notIn',
  'blank',
  'notBlank',
]
const RANGE_OPS: readonly FilterOp[] = [
  'eq',
  'ne',
  'lt',
  'lte',
  'gt',
  'gte',
  'between',
  'in',
  'notIn',
  'blank',
  'notBlank',
]
const SET_OPS: readonly FilterOp[] = ['in', 'notIn', 'blank', 'notBlank']

const collator = new Intl.Collator(undefined, { numeric: true })

/** A codec read that never throws: bad input gives `undefined`, with no `onInvalid` report. */
function quiet<Raw, V, O>(codec: Codec<Raw, V, O>, raw: Raw, options?: O): V | undefined {
  try {
    return parseWith(codec, raw, options)
  } catch {
    return undefined
  }
}

/** The group and decimal separators of a locale. */
function separators(locale?: string) {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6)
  return {
    group: parts.find(p => p.type === 'group')?.value ?? ',',
    point: parts.find(p => p.type === 'decimal')?.value ?? '.',
  }
}

/**
 * Turns locale number text into plain decimal text (`1.234,5` in `de-DE` gives `1234.5`). It
 * drops currency signs, letters and spaces. Text that is not a number gives `undefined`, and so
 * does an exponent: with no letters, `1e3` is 13.
 */
export function normalizeNumber(text: string, locale?: string): string | undefined {
  if (/\de[-+]?\d/i.test(text)) return undefined
  const { group, point } = separators(locale)
  const plain = asciiMinus(text)
    .split(group)
    .join('')
    .split(point)
    .join('.')
    .replace(/[^\d.+-]/g, '')
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(plain) ? plain : undefined
}

function plusFormat<T>(f: (value: T, locale?: string) => string) {
  return (value: T | null | undefined, locale?: string) =>
    isNullOrUndefined(value) ? '' : f(value, locale)
}

/** Adds exact values `coefficient / 10 ** scale` at the largest scale. */
function exactSum(values: readonly { coefficient: bigint; scale: number }[]) {
  // A loop, not `Math.max(...scales)`: a call takes only about 100,000 arguments.
  let scale = 0
  for (const v of values) scale = Math.max(scale, v.scale)
  let sum = 0n
  for (const v of values) sum += v.coefficient * 10n ** BigInt(scale - v.scale)
  return { sum, scale }
}

/** Locales such as `sv-SE` write a negative number with U+2212, not with the ASCII hyphen. */
const asciiMinus = (text: string) => text.replaceAll('\u2212', '-')

const present = <T>(values: readonly (T | null | undefined)[]) =>
  values.filter((v): v is T => !isNullOrUndefined(v))

export const textType: ColumnType<string> = {
  name: 'text',
  isValue: isString,
  compare: (a, b) => collator.compare(a, b),
  format: plusFormat(v => v),
  parse: text => text,
  filterOps: TEXT_OPS,
  aggregate: 'count',
}

export const numberType: ColumnType<number> = {
  name: 'number',
  isValue: (v): v is number => isNumber(v) && !Number.isNaN(v),
  compare: (a, b) => a - b,
  format: plusFormat((v, locale) => new Intl.NumberFormat(locale).format(v)),
  plain: v => String(v),
  parse: (text, locale) => {
    const plain = normalizeNumber(text, locale)
    return plain === undefined ? undefined : Number(plain)
  },
  filterOps: RANGE_OPS,
  aggregate: 'sum',
  sum: values => present(values).reduce((s, v) => s + v, 0),
}

/**
 * Integers of any size (`bigint`). They compare, filter and sum exactly past
 * `Number.MAX_SAFE_INTEGER`. Text reads only when it is an integer, with the group separators
 * of the locale: `1.5` and `1e3` do not read.
 */
export const bigintType: ColumnType<bigint> = {
  name: 'bigint',
  isValue: isBigint,
  compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
  format: plusFormat((v, locale) => new Intl.NumberFormat(locale).format(v)),
  plain: v => String(v),
  parse: (text, locale) => {
    const plain = asciiMinus(text).split(separators(locale).group).join('').replace(/\s/g, '')
    // The check comes first: `BigInt()` throws on text that is not an integer.
    return /^[-+]?\d+$/.test(plain) ? BigInt(plain) : undefined
  },
  filterOps: RANGE_OPS,
  aggregate: 'sum',
  sum: values => present(values).reduce((s, v) => s + v, 0n),
}

export interface MoneyTypeOptions {
  /** The currency of text with no currency code in it. Default `USD`. */
  currency?: string
}

/**
 * Money values (Millwork `Money`). Values of one currency compare by amount. Values of two
 * currencies compare by currency code. The sum is exact and has no value for mixed currencies.
 */
export function moneyType({ currency = 'USD' }: MoneyTypeOptions = {}): ColumnType<Money> {
  const scaled = (m: Money, scale: number) => m.amount * 10n ** BigInt(scale - m.scale)
  return {
    name: 'money',
    isValue: (v): v is Money => money.isValue(v),
    compare: (a, b) => {
      if (a.currency !== b.currency) return a.currency < b.currency ? -1 : 1
      const scale = Math.max(a.scale, b.scale)
      const d = scaled(a, scale) - scaled(b, scale)
      return d < 0n ? -1 : d > 0n ? 1 : 0
    },
    format: plusFormat((m, locale) =>
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency: m.currency,
        minimumFractionDigits: m.scale,
        maximumFractionDigits: m.scale,
      }).format(m.toDecimalString() as Intl.StringNumericLiteral),
    ),
    plain: m => m.toDecimalString(),
    parse: (text, locale) => {
      const code = /\b[A-Z]{3}\b/.exec(text)?.[0] ?? currency
      const amount = normalizeNumber(text.replace(code, ''), locale)
      return amount === undefined
        ? undefined
        : quiet(money, { amount, currency: code }, { wire: 'decimal' })
    },
    filterOps: RANGE_OPS,
    aggregate: 'sum',
    sum: values => {
      const list = present(values)
      const first = list[0]
      if (!first || list.some(m => m.currency !== first.currency)) return undefined
      const { sum, scale } = exactSum(list.map(m => ({ coefficient: m.amount, scale: m.scale })))
      return new Money(sum, first.currency, scale)
    },
  }
}

const decimalText = (d: Decimal) => d.toString() as Intl.StringNumericLiteral

/** Exact decimal values (Millwork `Decimal`). The text keeps the scale of the value. */
export const decimalType: ColumnType<Decimal> = {
  name: 'decimal',
  isValue: (v): v is Decimal => decimal.isValue(v),
  compare: (a, b) => a.compare(b),
  format: plusFormat((d, locale) =>
    new Intl.NumberFormat(locale, {
      minimumFractionDigits: d.scale,
      maximumFractionDigits: d.scale,
    }).format(decimalText(d)),
  ),
  plain: d => d.toString(),
  parse: (text, locale) => {
    const plain = normalizeNumber(text, locale)
    return plain === undefined ? undefined : quiet(decimal, plain)
  },
  filterOps: RANGE_OPS,
  aggregate: 'sum',
  sum: values => {
    const list = present(values)
    if (list.length === 0) return undefined
    const { sum, scale } = exactSum(list)
    return Decimal.from(String(sum)).movePoint(-scale)
  },
}

/** Percent values (Millwork `Percent`). Text such as `7.5%` or `7.5` reads as 7.5 %. */
export const percentType: ColumnType<Percent> = {
  name: 'percent',
  isValue: (v): v is Percent => percent.isValue(v),
  compare: (a, b) => a.fraction.compare(b.fraction),
  plain: p => p.in('percent').toString(),
  format: plusFormat((p, locale) =>
    new Intl.NumberFormat(locale, {
      style: 'percent',
      maximumFractionDigits: Math.min(20, Math.max(0, p.fraction.scale - 2)),
    }).format(decimalText(p.fraction)),
  ),
  parse: (text, locale) => {
    const plain = normalizeNumber(text, locale)
    return plain === undefined ? undefined : quiet(percent, plain, { unit: 'percent' })
  },
  filterOps: RANGE_OPS,
  aggregate: 'count',
}

/** A date value: a `Date`, an epoch number or ISO text. */
export type DateLike = Date | number | string

/** Epoch milliseconds. ISO text with no zone is UTC, as in the Lattice protocol. */
function toTime(value: DateLike): number {
  if (isDate(value)) return value.getTime()
  if (isNumber(value)) return value
  // `Date.parse` skips text in parentheses, so a zone in them comes out. A sort reads each value
  // many times, and `includes` is quick.
  const text = value.includes('(') ? value.replace(/\((UTC|GMT)\)/i, ' $1') : value
  return Date.parse(/\dT[^Z+-]*$/.test(text) ? `${text}Z` : text)
}

const ISO_DATE = /^\s*(\d{4}|[-+]\d{6})(-\d{2}(-\d{2})?)?(T.*)?\s*$/
/** An offset with the name of its zone, as JavaScript writes it: `GMT+0100 (CET)`. */
const NAMED_OFFSET = /(\s|:\d{2}(?:\.\d+)?|[AP]M)(?:GMT|UTC)?[-+]\d{1,2}(?::?\d{2})?\s*\([^)]*\)?/i
/** Text in parentheses. `Date.parse` skips it, but `toTime` reads `(UTC)` and `(GMT)`. */
const COMMENT = /\((?!UTC\)|GMT\))[^)]*\)?/gi
/** The other zone names that `Date.parse` knows. Java writes them: `Fri Mar 01 23:30:00 EST 2024`. */
const US_ZONE = /\b[ECMP][SD]T\b/i
const UTC_NAME = /(^|[^a-z])(Z|UTC?|GMT)(?![a-z])/i
/** An offset after a time. A different hyphen is part of the date: `9:30 3-1-2024`. */
const OFFSET = /^[^:]*:(.*\+|.*(\s|[AP]M)-|(.*:)?\d+(\.\d+)?-)\d/i

/**
 * The time of text with a time zone, else undefined. Text with the name of a zone has the local
 * time of its writer. This reads that local time as UTC, so the day stays the day in the text.
 */
function zonedTime(value: string): number | undefined {
  const text = value.replace(NAMED_OFFSET, '$1 Z').replace(COMMENT, ' ').replace(US_ZONE, ' Z')
  if (!UTC_NAME.test(text) && !OFFSET.test(text)) return undefined
  const time = toTime(text)
  return Number.isNaN(time) ? toTime(value) : time
}

/**
 * The time of a calendar date. `Date.parse` reads text such as `Mar 1, 2024` in the runtime time
 * zone, so its local day becomes the UTC day. ISO text and text with an offset stay as they are.
 */
function toDayTime(value: DateLike): number {
  const time = toTime(value)
  if (!isString(value) || Number.isNaN(time) || ISO_DATE.test(value)) return time
  const zoned = zonedTime(value)
  if (zoned !== undefined) return zoned
  const local = new Date(time)
  return Date.UTC(local.getFullYear(), local.getMonth(), local.getDate())
}

function dateType_(name: 'date' | 'datetime', options: Intl.DateTimeFormatOptions) {
  const timeOf = name === 'date' ? toDayTime : toTime
  const type: ColumnType<DateLike> = {
    name,
    isValue: (v): v is DateLike =>
      (isDate(v) || isNumber(v) || isString(v)) && !Number.isNaN(new Date(timeOf(v)).getTime()),
    compare: (a, b) => timeOf(a) - timeOf(b),
    // ISO text: the date part for a date, the full UTC time for a date-time.
    plain: v => {
      const iso = new Date(timeOf(v)).toISOString()
      return name === 'date' ? iso.slice(0, 10) : iso
    },
    format: plusFormat((v, locale) =>
      new Intl.DateTimeFormat(locale, options).format(new Date(timeOf(v))),
    ),
    parse: text => {
      const time = timeOf(text.trim())
      return Number.isNaN(time) ? undefined : new Date(time)
    },
    filterOps: RANGE_OPS,
    aggregate: 'count',
  }
  return type as Omit<ColumnType<DateLike>, 'parse'> & { parse(text: string): Date | undefined }
}

/**
 * Calendar dates. Millwork core has no date type, so values are `Date`, epoch numbers or ISO
 * text. A date is a UTC midnight, and the text shows it in UTC, so the day does not move.
 */
export const dateType = dateType_('date', { dateStyle: 'medium', timeZone: 'UTC' })

/** Points in time. The text shows them in the runtime time zone. */
export const datetimeType = dateType_('datetime', { dateStyle: 'medium', timeStyle: 'short' })

/** Booleans. Text such as `yes`, `1`, `on` and `true` reads through the Millwork `boolean-ish` codec. */
export const booleanType: ColumnType<boolean> = {
  name: 'boolean',
  isValue: isBoolean,
  compare: (a, b) => Number(a) - Number(b),
  format: plusFormat(v => (v ? 'Yes' : 'No')),
  parse: text => quiet(booleanIsh, text.trim()),
  filterOps: ['eq', 'blank', 'notBlank'],
  aggregate: 'count',
}

/** The part of a real-enums class that an enum column reads. */
export interface EnumLike<E extends { value: string; label: string }> {
  readonly values: readonly E[]
}

/**
 * Values of a real-enums class. They sort in declaration order and show as `label`. Text reads
 * by value, then by label (case is ignored).
 */
export function enumType<E extends { value: string; label: string }>(
  Cls: EnumLike<E>,
): ColumnType<E> {
  const values = (): readonly E[] => Cls.values
  return {
    name: 'enum',
    isValue: (v): v is E => values().includes(v as E),
    compare: (a, b) => values().indexOf(a) - values().indexOf(b),
    format: plusFormat(v => v.label),
    parse: text => {
      const t = text.trim()
      return (
        values().find(v => v.value === t) ??
        values().find(v => v.label.toLowerCase() === t.toLowerCase())
      )
    },
    filterOps: SET_OPS,
    aggregate: 'count',
    values,
  }
}

/** URLs, through the Millwork `url` codec: only `http:`, `https:`, `mailto:` and `tel:` read. */
export const urlType: ColumnType<URL> = {
  name: 'url',
  isValue: isUrlInstance,
  compare: (a, b) => collator.compare(a.href, b.href),
  format: plusFormat(v => v.href),
  parse: text => quiet(url, text.trim()),
  filterOps: TEXT_OPS,
  aggregate: 'count',
}

/** Email addresses, through the Millwork `email` codec. */
export const emailType: ColumnType<string> = {
  name: 'email',
  isValue: isString,
  compare: (a, b) => collator.compare(a.toLowerCase(), b.toLowerCase()),
  format: plusFormat(v => v),
  parse: text => quiet(email, text.trim()),
  filterOps: TEXT_OPS,
  aggregate: 'count',
}

const json = (v: unknown) => JSON.stringify(v) ?? ''

/** JSON values. They compare and filter by their JSON text. */
export const jsonType: ColumnType<unknown> = {
  name: 'json',
  isValue: (v): v is unknown => v !== undefined,
  compare: (a, b) => collator.compare(json(a), json(b)),
  format: plusFormat(json),
  parse: text => {
    try {
      return JSON.parse(text) as unknown
    } catch {
      return undefined
    }
  },
  filterOps: ['contains', 'blank', 'notBlank'],
  aggregate: 'count',
}
