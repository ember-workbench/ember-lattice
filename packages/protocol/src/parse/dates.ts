import { isString } from '@sindresorhus/is'

/**
 * Date-only or date-time, ISO 8601. A date-time without a zone is UTC. The written year is 0001
 * to 9999. The groups are year, month, day, hour, minute, second, fraction, offset hour and
 * offset minute.
 */
export const ISO_DATE =
  /^(?!0000)(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?(?:Z|[+-](\d{2}):(\d{2}))?)?$/

function daysInMonth(y: number, mo: number): number {
  const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)
  if (mo === 2) return leap ? 29 : 28
  return [4, 6, 9, 11].includes(mo) ? 30 : 31
}

const dayExists = (y: number, mo: number, d: number) =>
  mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo)

function timeExists(h: number, mi: number, s: number, fraction: number): boolean {
  if (h === 24) return mi === 0 && s === 0 && fraction === 0
  return h < 24 && mi < 60 && s < 60
}

/**
 * True when the string has the `ISO_DATE` form and each field exists on the calendar. Hour 24 is
 * permitted only as `24:00`, `24:00:00` or with a zero fraction (the ISO 8601 end of the day).
 */
export function isDateString(value: unknown): value is string {
  const m = isString(value) ? ISO_DATE.exec(value) : null
  if (!m) return false
  const [y, mo, d, h, mi, s, frac, oh, om] = m.slice(1).map(x => Number(x ?? 0))
  return dayExists(y, mo, d) && timeExists(h, mi, s, frac) && oh < 24 && om < 60
}
