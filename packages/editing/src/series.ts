// The values of a fill-handle drag (plan section 7): a series of numbers, dates, or text with a
// trailing number extends; other values repeat.
import is from '@sindresorhus/is'

const DAY = 86_400_000
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const TRAILING_NUMBER = /^(.*?)(\d+)$/
/** The text before the count is a part of an amount: a sign, a currency sign, `1.` or `1,`. */
const AMOUNT_PREFIX = /^[\s\p{Sc}+-]*$|\d[.,'’\s]$/u

/** The step of the last two values, or `single` when there is one value. */
const stepOf = (list: readonly number[], single: number) =>
  list.length >= 2 ? list[list.length - 1]! - list[list.length - 2]! : single

const extend = <T>(
  list: readonly number[],
  single: number,
  count: number,
  out: (n: number) => T,
) => {
  const step = stepOf(list, single)
  const last = list[list.length - 1]!
  return Array.from({ length: count }, (_, i) => out(last + step * (i + 1)))
}

/** Writes a number of a series after its prefix, with at least `width` digits. */
function countedText(prefix: string, width: number): (n: number) => string {
  const pad = (n: number) => String(Math.abs(n)).padStart(width, '0')
  // After zero the count goes up again, as in a spreadsheet: there is no `Item -1`.
  if (!AMOUNT_PREFIX.test(prefix)) return n => `${prefix}${pad(n)}`
  // An amount goes below zero: `2`, `1`, `0`, `-1`.
  const sign = prefix.endsWith('-') ? -1 : 1
  const start = sign < 0 ? prefix.slice(0, -1) : prefix
  return n => `${start}${n * sign < 0 ? '-' : ''}${pad(n)}`
}

/** The `count` values after `source`. */
export function fillSeries(source: readonly unknown[], count: number): unknown[] {
  if (source.length === 0) return []
  if (source.every(is.number)) return extend(source, 0, count, n => n)
  if (source.every(is.date)) {
    return extend(
      source.map(d => d.getTime()),
      DAY,
      count,
      n => new Date(n),
    )
  }
  if (source.every(is.string)) {
    if (source.every(s => ISO_DATE.test(s))) {
      const times = source.map(s => Date.parse(`${s}T00:00:00Z`))
      return extend(times, DAY, count, n => new Date(n).toISOString().slice(0, 10))
    }
    const parts = source.map(s => TRAILING_NUMBER.exec(s))
    const prefix = parts[0]?.[1]
    // A number that is too large is a serial number: the count would change its other digits.
    const isCounted = (p: RegExpExecArray | null) =>
      p !== null && p[1] === prefix && Number.isSafeInteger(Number(p[2]))
    if (parts.every(isCounted)) {
      const digits = parts[parts.length - 1]![2]!
      const numbers = parts.map(p => Number(p![2]))
      return extend(numbers, 1, count, countedText(prefix!, digits.length))
    }
  }
  return Array.from({ length: count }, (_, i) => source[i % source.length])
}
