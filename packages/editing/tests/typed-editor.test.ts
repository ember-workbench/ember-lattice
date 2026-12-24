import { afterEach, describe, expect, it } from 'vitest'
import { decimalType, dateType, numberType } from '../../column-types/src/index.ts'

type Column = object
type Parse = (text: string) => unknown
interface TypedEditor {
  editorOf(column: Column): unknown
  parserOf(column: Column, locale?: string): Parse | undefined
  toControl(column: Column, value: unknown): unknown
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

  it('reads the plain text back, also in a locale with a decimal comma', () => {
    inGerman()
    const col = column(decimalType)
    expect(toControl(col, amount)).toBe('1234.5')
    expect(String(fromControl(col, amount, '1234.6', 'de-DE'))).toBe('1234.6')
    expect(String(fromControl(col, amount, '-0.75', 'de-DE'))).toBe('-0.75')
    expect(String(fromControl(col, amount, '1.234,6', 'de-DE'))).toBe('1234.6')
    expect(String(fromControl(col, amount, '1234,6', 'de-DE'))).toBe('1234.6')
    expect(String(fromControl(col, amount, '1,234.6', 'en-US'))).toBe('1234.6')
  })

  it('gives a date as ISO text, and keeps text that does not read', () => {
    const col = column(dateType)
    const day = new Date(Date.UTC(2024, 2, 1))
    expect(toControl(col, day)).toBe('2024-03-01')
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
