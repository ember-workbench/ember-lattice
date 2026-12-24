// Numbers in a format code, and the General format.
import type { NumberToken } from './parse.ts'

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

const countOf = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length

function readPattern(pattern: string) {
  const [int = '', frac = ''] = pattern.split('.')
  const places = int.replace(/,+$/, '')
  return {
    /** Each comma at the end of the integer part divides by 1000. */
    scale: int.length - places.length,
    thousands: places.includes(','),
    minInt: countOf(places, /0/g),
    intDigits: Math.max(1, countOf(places, /[0#?]/g)),
    hasDot: pattern.includes('.'),
    fracMax: countOf(frac, /[0#?]/g),
    fracMin: frac.replace(/[#]+$/, '').length,
  }
}

/** The mantissa with `intDigits` digits before the point, and the text of the exponent. */
function scientific(
  v: number,
  exp: { sign: boolean; digits: number },
  intDigits: number,
  fracMax: number,
): [mantissa: number, exponent: string] {
  let e = v === 0 ? 0 : Math.floor(Math.log10(v)) - (intDigits - 1)
  let mantissa = round(v / 10 ** e, fracMax)
  if (mantissa >= 10 ** intDigits) {
    e += 1
    mantissa = round(v / 10 ** e, fracMax)
  }
  const plus = exp.sign ? '+' : ''
  return [mantissa, `E${e < 0 ? '-' : plus}${String(Math.abs(e)).padStart(exp.digits, '0')}`]
}

/** Removes the zeros at the end that are more than `min` digits, and adds the zeros up to `min`. */
function trimFraction(digits: string, min: number): string {
  let out = digits
  while (out.length > min && out.endsWith('0')) out = out.slice(0, -1)
  return out.padEnd(min, '0')
}

export function formatNum(v: number, token: NumberToken, locale: string): string {
  const sep = separators(locale)
  const p = readPattern(token.pattern)
  let value = v / 1000 ** p.scale
  let exponent = ''
  if (token.exp) [value, exponent] = scientific(value, token.exp, p.intDigits, p.fracMax)
  const [rawInt, rawFrac = ''] = round(value, p.fracMax).toFixed(p.fracMax).split('.')
  const padded = (rawInt === '0' ? '' : rawInt!).padStart(p.minInt, '0')
  const int = p.thousands ? groupDigits(padded, sep.group) : padded
  const frac = trimFraction(rawFrac, p.fracMin)
  return int + (p.hasDot ? sep.decimal + frac : '') + exponent
}

export function formatGeneral(v: number, locale: string): string {
  const abs = Math.abs(v)
  const text = abs !== 0 && (abs >= 1e11 || abs < 1e-9) ? generalExponent(abs) : generalPlain(abs)
  return (v < 0 ? '-' : '') + text.replace('.', separators(locale).decimal)
}

function generalExponent(abs: number): string {
  const [mantissa, e] = abs.toExponential(5).split('e')
  const exp = Number(e)
  const digits = String(Math.abs(exp)).padStart(2, '0')
  return `${mantissa!.replace(/\.?0+$/, '')}E${exp < 0 ? '-' : '+'}${digits}`
}

function generalPlain(abs: number): string {
  const digits = Math.max(0, 10 - String(Math.floor(abs)).length)
  const fixed = round(abs, digits).toFixed(digits)
  // Only zeros after the point go: `1200` has no point.
  return digits === 0 ? fixed : fixed.replace(/\.?0+$/, '')
}
