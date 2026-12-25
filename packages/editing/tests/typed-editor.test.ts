import { afterEach, describe, expect, it } from 'vitest'
import {
  dateType,
  decimalType,
  moneyType,
  numberType,
  percentType,
} from '../../column-types/src/index.ts'

type Column = object
type Parse = (text: string) => unknown
interface TypedEditor {
  editorOf(column: Column): unknown
  parserOf(column: Column, locale?: string): Parse | undefined
  toControl(column: Column, value: unknown, locale?: string): unknown
  fromControl(column: Column, rowValue: unknown, value: unknown, locale?: string): unknown
}

// The source needs the column meta that `src/index.ts` declares, and that file imports `.gts`
// files, which the type check of these tests cannot read. So the import has its own types.
const source = '../src/typed-editor.ts'
const { editorOf, fromControl, parserOf, toControl } = (await import(
  /* @vite-ignore */ source
)) as TypedEditor

const column = (type: unknown, lattice: object = { editable: true }): Column => ({
  columnDef: { meta: { columnType: type, lattice } },
})

const amount = decimalType.parse('1234.5', 'en-US')!

describe('the text of a value object in a control', () => {
  const Original = Intl.NumberFormat
  afterEach(() => {
    Intl.NumberFormat = Original
  })

  /** A browser in German: the default locale of `Intl.NumberFormat`. */
  const inGerman = () => {
    Intl.NumberFormat = new Proxy(Original, {
      construct: (target, [locale, options]) => new target(locale ?? 'de-DE', options),
    })
  }

  it('writes the text with the decimal sign of the locale, and reads it in the locale', () => {
    const col = column(decimalType)
    const read = (text: string, locale: string) => String(fromControl(col, amount, text, locale))
    expect(toControl(col, amount, 'de-DE')).toBe('1234,5')
    expect(toControl(col, amount, 'en-US')).toBe('1234.5')
    expect(read('1234,6', 'de-DE')).toBe('1234.6')
    expect(read('-0,75', 'de-DE')).toBe('-0.75')
    expect(read('1.234,6', 'de-DE')).toBe('1234.6')
    expect(read('1,234.6', 'en-US')).toBe('1234.6')
  })

  it.each(['number', 'range', 'currency'])('gives the plain number to the %s control', editor => {
    expect(toControl(column(decimalType, { editor }), amount, 'de-DE')).toBe('1234.5')
  })

  it('uses the locale of the browser when the app sets no locale', () => {
    inGerman()
    const col = column(decimalType)
    expect(toControl(col, amount)).toBe('1234,5')
    expect(String(fromControl(col, amount, '1234,6'))).toBe('1234.6')
    expect(String(fromControl(col, amount, '1.234'))).toBe('1234')
  })

  it.each(['de-DE', 'pt-BR', 'es-ES', 'it-IT', 'da-DK', 'nl-NL', 'tr-TR', 'id-ID'])(
    'reads a point as a group sign in %s',
    locale => {
      for (const type of [decimalType, moneyType({ currency: 'EUR' }), percentType]) {
        const col = column(type)
        const old = type.parse('7', 'en-US')
        const read = (text: string) => toControl(col, fromControl(col, old, text, locale), 'en-US')
        expect(Number(read('1.234'))).toBe(1234)
        expect(Number(read('12.345'))).toBe(12345)
        expect(Number(read('-1.234'))).toBe(-1234)
        expect(Number(read('1.234.567'))).toBe(1234567)
        expect(Number(read('1.234,00'))).toBe(1234)
      }
    },
  )

  it.each(['de-DE', 'de-AT', 'de-CH', 'fr-FR', 'sv-SE', 'pl-PL', 'ar-EG', 'fa-IR', 'en-IN'])(
    'gives each value back from its own text in %s',
    locale => {
      for (const type of [decimalType, moneyType(), percentType]) {
        const col = column(type)
        for (const text of ['0', '7.50', '-0.75', '1234', '1234.5', '-1234567.89']) {
          const value = type.parse(text, 'en-US')
          const back = fromControl(col, value, toControl(col, value, locale), locale)
          expect(back).toEqual(value)
        }
      }
    },
  )

  it('keeps the point for a type that reads only its own plain text', () => {
    const plainOnly = {
      name: 'decimal',
      format: String,
      plain: (value: { text: string }) => value.text,
      parse: (text: string) => (/^\d+(\.\d+)?$/.test(text) ? { text } : undefined),
    }
    const col = column(plainOnly)
    const value = { text: '1234.5' }
    expect(toControl(col, value, 'de-DE')).toBe('1234.5')
    expect(fromControl(col, value, '1234.6', 'de-DE')).toEqual({ text: '1234.6' })
    expect(toControl(column({ ...plainOnly, parse: undefined }), value, 'de-DE')).toBe('1234.5')
    const noComma = { ...plainOnly, parse: (text: string) => ({ text: text.replace(',', '') }) }
    expect(toControl(column(noComma), value, 'de-DE')).toBe('1234.5')
  })

  it('gives a date as ISO text, and keeps text that does not read', () => {
    const col = column(dateType)
    const day = new Date(Date.UTC(2024, 2, 1))
    expect(toControl(col, day, 'de-DE')).toBe('2024-03-01')
    expect(fromControl(col, day, '2024-03-02', 'de-DE')).toEqual(new Date(Date.UTC(2024, 2, 2)))
    expect(fromControl(col, day, 'soon', 'de-DE')).toBe('soon')
    expect(fromControl(col, '2024-03-01', '2024-03-02', 'de-DE')).toBe('2024-03-02')
    expect(fromControl(col, day, null, 'de-DE')).toBeNull()
  })

  it('gives other values to the control and back as they are', () => {
    const col = column(numberType)
    expect(toControl(col, 5)).toBe(5)
    expect(fromControl(col, 5, '6', 'de-DE')).toBe('6')
    expect(toControl(column(undefined), 5)).toBe(5)
    expect(toControl(column(decimalType), null)).toBeNull()
  })
})

describe('the editor and the parser of a column', () => {
  it('uses the meta, then the type of an editable column', () => {
    expect(editorOf(column(decimalType))).toBe('input')
    expect(editorOf(column(decimalType, {}))).toBeUndefined()
    expect(editorOf(column(decimalType, { editor: 'number' }))).toBe('number')
    expect(editorOf(column(undefined))).toBeUndefined()
    const parse = (text: string) => text.length
    expect(parserOf(column(numberType, { parse }), 'en-US')).toBe(parse)
    expect(parserOf(column(undefined), 'en-US')).toBeUndefined()
    expect(parserOf(column(numberType), 'de-DE')!('1,5')).toBe(1.5)
    expect(parserOf(column(numberType), 'de-DE')!('x')).toBe('x')
  })
})
