// Dates in a format code. Dates are Excel serials in the 1900 system, computed in UTC.
import type { DateToken, Section } from './parse.ts'

const DAY_MS = 86_400_000

/** The month, the date and the weekday of a day number. Day 60 is 1900-02-29, a Wednesday in Excel. */
function calendarDate(day: number) {
  if (day === 60) return { y: 1900, M: 1, d: 29, weekday: 3 }
  const date = new Date(Date.UTC(1899, 11, day < 60 ? 31 : 30) + day * DAY_MS)
  return {
    y: date.getUTCFullYear(),
    M: date.getUTCMonth(),
    d: date.getUTCDate(),
    weekday: date.getUTCDay(),
  }
}

/** Splits an Excel serial (1900 system) into UTC date and time parts. */
function serialParts(serial: number) {
  let day = Math.floor(serial)
  let seconds = Math.round((serial - day) * 86400)
  if (seconds >= 86400) {
    day += 1
    seconds -= 86400
  }
  return {
    ...calendarDate(day),
    h: Math.floor(seconds / 3600),
    m: Math.floor(seconds / 60) % 60,
    s: seconds % 60,
    // Rounded as `seconds` is: 13 minutes is 779.9999999 s in binary.
    totalSeconds: Math.round(serial * 86400),
  }
}

type SerialParts = ReturnType<typeof serialParts>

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

const pad = (n: number, len: number) => String(n).padStart(len >= 2 ? 2 : 1, '0')

const MONTH_NAMES = new Map<number, 'short' | 'long'>([
  [3, 'short'],
  [4, 'long'],
])

function monthText(month: number, len: number, locale: string): string {
  if (len <= 2) return pad(month + 1, len)
  const option = { month: MONTH_NAMES.get(len) ?? 'narrow' } as const
  return name(locale, option, new Date(Date.UTC(2001, month, 1)))
}

function dayText(day: number, weekday: number, len: number, locale: string): string {
  if (len <= 2) return pad(day, len)
  // 2001-01-07 is a Sunday, so day `weekday` of that week has the right name.
  const date = new Date(Date.UTC(2001, 0, 7 + weekday))
  return name(locale, { weekday: len === 3 ? 'short' : 'long' }, date)
}

/** `AM/PM` or `A/P`, by the text in the code. */
function halfDay(hour: number, code: string): string {
  const letter = hour >= 12 ? 'P' : 'A'
  return code.length > 3 ? `${letter}M` : letter
}

function partText(token: DateToken, p: SerialParts, twelve: boolean, locale: string): string {
  const len = token.len
  switch (token.part) {
    case 'y':
      return len <= 2 ? pad(p.y % 100, 2) : String(p.y)
    case 'M':
      return monthText(p.M, len, locale)
    case 'd':
      return dayText(p.d, p.weekday, len, locale)
    case 'h':
      return pad(twelve ? p.h % 12 || 12 : p.h, len)
    case 'ampm':
      return halfDay(p.h, token.ampm!)
    default:
      return pad(COUNTS[token.part](p), len)
  }
}

/** The parts that are a plain count: minutes, seconds, and the elapsed time. */
const COUNTS = {
  m: (p: SerialParts) => p.m,
  s: (p: SerialParts) => p.s,
  eh: (p: SerialParts) => Math.floor(p.totalSeconds / 3600),
  em: (p: SerialParts) => Math.floor(p.totalSeconds / 60),
  es: (p: SerialParts) => p.totalSeconds,
}

export function formatDate(serial: number, section: Section, locale: string): string {
  const p = serialParts(serial)
  const twelve = section.tokens.some(t => t.t === 'date' && t.part === 'ampm')
  return section.tokens
    .map(token => {
      if (token.t === 'lit') return token.v
      return token.t === 'date' ? partText(token, p, twelve, locale) : ''
    })
    .join('')
}
