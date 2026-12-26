import { describe, expect, it } from 'vitest'
import { formatValue, parseFormat } from '../src/format/index.ts'

const text = (value: Parameters<typeof formatValue>[0], code: string, locale?: string) =>
  formatValue(value, code, locale).text

describe('number formats', () => {
  it('formats General', () => {
    expect(text(0.5, 'General')).toBe('0.5')
    expect(text(1 / 3, 'General')).toBe('0.333333333')
    expect(text(1234567, 'General')).toBe('1234567')
    expect(text('abc', 'General')).toBe('abc')
    expect(text(true, 'General')).toBe('TRUE')
  })

  it('formats digits, thousands and decimals', () => {
    expect(text(1234.567, '#,##0.00')).toBe('1,234.57')
    expect(text(0.5, '0.00')).toBe('0.50')
    expect(text(0.5, '#.##')).toBe('.5')
    expect(text(7, '000')).toBe('007')
    expect(text(1234567, '#,##0,')).toBe('1,235')
  })

  it('rounds half away from zero', () => {
    expect(text(1.005, '0.00')).toBe('1.01')
    expect(text(2.5, '0')).toBe('3')
    expect(text(-2.5, '0')).toBe('-3')
  })

  it('formats percent and scientific', () => {
    expect(text(0.256, '0%')).toBe('26%')
    expect(text(0.2567, '0.0%')).toBe('25.7%')
    expect(text(12345, '0.00E+00')).toBe('1.23E+04')
    expect(text(0.00012, '0.0E+0')).toBe('1.2E-4')
  })

  it('formats dates and times from serials, in UTC', () => {
    expect(text(46024, 'yyyy-mm-dd')).toBe('2026-01-02')
    expect(text(46024.5, 'dd/mm/yyyy hh:mm')).toBe('02/01/2026 12:00')
    expect(text(46024, 'mmm d, yyyy')).toBe('Jan 2, 2026')
    expect(text(46024, 'dddd, mmmm d')).toBe('Friday, January 2')
    expect(text(0.75, 'h:mm AM/PM')).toBe('6:00 PM')
    expect(text(0.5 + 1 / 86400, 'hh:mm:ss')).toBe('12:00:01')
    expect(text(1.5, '[h]:mm')).toBe('36:00')
  })

  it('keeps the Excel 1900 leap-year bug at serial 60', () => {
    expect(text(59, 'yyyy-mm-dd')).toBe('1900-02-28')
    expect(text(60, 'yyyy-mm-dd')).toBe('1900-02-29')
    expect(text(61, 'yyyy-mm-dd')).toBe('1900-03-01')
  })

  it('picks a section and a color by the sign, and uses the text section', () => {
    expect(formatValue(-5, '#,##0.00;[Red]-#,##0.00')).toEqual({ text: '-5.00', color: 'red' })
    expect(formatValue(5, '[Blue]0;[Red]0')).toEqual({ text: '5', color: 'blue' })
    expect(text(-3, '0.00;(0.00);"zero";"text: "@')).toBe('(3.00)')
    expect(text(0, '0.00;(0.00);"zero";"text: "@')).toBe('zero')
    expect(text('a', '0.00;(0.00);"zero";"text: "@')).toBe('text: a')
    expect(text(-3, '0.00;0.00')).toBe('3.00')
  })

  it('reads conditions in brackets', () => {
    expect(text(150, '[>100]"big";[<0]"neg";0')).toBe('big')
    expect(text(5, '[>100]"big";[<0]"neg";0')).toBe('5')
  })

  it('takes the separators and names from the locale', () => {
    expect(text(1234.5, '#,##0.00', 'de-DE')).toBe('1.234,50')
    expect(text(46024, 'mmmm', 'fr-FR')).toBe('janvier')
  })

  it('shows literals, escapes and padding', () => {
    expect(text(5, '"$"0.00')).toBe('$5.00')
    expect(text(5, '\\€0')).toBe('€5')
    expect(text(5, '0_)')).toBe('5 ')
  })

  it('caches the parse of a format code', () => {
    expect(parseFormat('0.00')).toBe(parseFormat('0.00'))
  })
})

describe('General and text sections', () => {
  it('keeps the zeros at the end of a number with ten digits or more', () => {
    expect(text(1234567890, 'General')).toBe('1234567890')
    expect(text(-10_000_000_000, 'General')).toBe('-10000000000')
    expect(text(12_345_678_900.5, 'General')).toBe('12345678901')
  })

  it('shows a number in a cell with the Text format', () => {
    expect(text(5, '@')).toBe('5')
    expect(text(-1.5, '@')).toBe('-1.5')
    expect(text(5, '"no. "@')).toBe('no. 5')
  })

  it('does not take a text section for a negative number or zero', () => {
    expect(text(-5, '0;@')).toBe('-5')
    expect(text(0, '0;-0;@')).toBe('0')
    expect(text('a', '0;@')).toBe('a')
  })

  it('counts elapsed minutes without a binary error', () => {
    const wrong = Array.from({ length: 5000 }, (_, n) => n).filter(
      n => text(n / 1440, '[m]') !== String(n),
    )
    expect(wrong).toEqual([])
  })
})
