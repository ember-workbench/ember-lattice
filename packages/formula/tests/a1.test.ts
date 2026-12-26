import { describe, expect, it } from 'vitest'
import {
  columnIndex,
  columnLabel,
  formulaNames,
  parseA1,
  printA1,
  scanFormula,
} from '../src/index.ts'

describe('column labels', () => {
  it('converts between a 0-based index and letters', () => {
    expect(columnLabel(0)).toBe('A')
    expect(columnLabel(25)).toBe('Z')
    expect(columnLabel(26)).toBe('AA')
    expect(columnLabel(16383)).toBe('XFD')
    expect(columnIndex('A')).toBe(0)
    expect(columnIndex('aa')).toBe(26)
    expect(columnIndex('XFD')).toBe(16383)
  })

  it('gives -1 after the last Excel column', () => {
    expect(columnIndex('XFE')).toBe(-1)
    expect(columnIndex('ABCD')).toBe(-1)
  })
})

describe('parseA1 and printA1', () => {
  it('parses a cell with $ flags', () => {
    expect(parseA1('$B$3')).toEqual({
      start: { col: 1, row: 2, colAbs: true, rowAbs: true },
    })
    expect(parseA1('c10')).toEqual({ start: { col: 2, row: 9, colAbs: false, rowAbs: false } })
  })

  it('parses a range, a cross-sheet ref and a quoted sheet name', () => {
    expect(printA1(parseA1('A1:$C$9')!)).toBe('A1:$C$9')
    expect(parseA1('Sheet2!A1')?.sheet).toBe('Sheet2')
    expect(parseA1("'My ''Q'' Sheet'!B2")?.sheet).toBe("My 'Q' Sheet")
    expect(printA1(parseA1("'My ''Q'' Sheet'!B2")!)).toBe("'My ''Q'' Sheet'!B2")
  })

  it('parses whole columns and whole rows', () => {
    expect(printA1(parseA1('a:$c')!)).toBe('A:$C')
    expect(printA1(parseA1('$1:3')!)).toBe('$1:3')
    expect(parseA1('A:A')?.start).toEqual({ col: 0, colAbs: false, rowAbs: false })
  })

  it('rejects text that is not a ref', () => {
    for (const text of ['ABCD1', 'A0', 'A1048577', 'TRUE', 'R2C3', 'A1:B', '1', 'Tax']) {
      expect(parseA1(text), text).toBeUndefined()
    }
  })
})

describe('parseA1 at the edges of a sheet', () => {
  it('takes the last cell, column and row, and rejects what is after them', () => {
    expect(parseA1('XFD1048576')?.start).toMatchObject({ col: 16_383, row: 1_048_575 })
    expect(parseA1('A:XFD')?.end).toEqual({ col: 16_383, colAbs: false, rowAbs: false })
    expect(parseA1('1:1048576')?.end).toEqual({ row: 1_048_575, colAbs: false, rowAbs: false })
    for (const text of ['XFE1', 'A1:XFE2', 'A1:B0', 'XFE:A', 'A:XFE', '0:1', '1:0', '1048577:1']) {
      expect(parseA1(text), text).toBeUndefined()
    }
    expect(parseA1('1:1048577')).toBeUndefined()
  })

  it('has no sheet and no end when the text has none', () => {
    expect(Object.keys(parseA1('A1')!)).toEqual(['start'])
    expect(Object.keys(parseA1('S!A1:B2')!).sort()).toEqual(['end', 'sheet', 'start'])
  })
})

describe('names with letters that are not ASCII', () => {
  const kinds = (formula: string) => scanFormula(formula).map(token => [token.kind, token.text])

  it('reads a sheet name with no quotes', () => {
    expect(kinds('=Umsätze!A1+Données.2!B$2+売上!C3')).toEqual([
      ['text', '='],
      ['ref', 'Umsätze!A1'],
      ['text', '+'],
      ['ref', 'Données.2!B$2'],
      ['text', '+'],
      ['ref', '売上!C3'],
    ])
    expect(parseA1('Umsätze!A1')?.sheet).toBe('Umsätze')
  })

  it('does not read a part of a name as a ref', () => {
    expect(kinds('=Straße1+Größe+A1é')).toEqual([['text', '=Straße1+Größe+A1é']])
    expect(formulaNames('=Straße1*Größe+größe+été(1)')).toEqual(['Straße1', 'Größe'])
  })

  it('reads a ref after a space or a sign that is not a letter', () => {
    expect(kinds('=A1\u00a0+\u00a0B2×C3')).toEqual([
      ['text', '='],
      ['ref', 'A1'],
      ['text', '\u00a0+\u00a0'],
      ['ref', 'B2'],
      ['text', '×'],
      ['ref', 'C3'],
    ])
  })
})

describe('scanFormula', () => {
  const refs = (formula: string) =>
    scanFormula(formula)
      .filter(token => token.kind === 'ref')
      .map(token => token.text)

  it('finds refs and leaves functions, names, strings and booleans', () => {
    expect(refs('=SUM(A1:B2)+LOG10(C3)*Tax+"D4"&TRUE')).toEqual(['A1:B2', 'C3'])
  })

  it('finds cross-sheet refs, quoted sheets, whole columns and rows', () => {
    expect(refs("=Sheet2!A1+'My Sheet'!$B$2+SUM(A:A)+SUM(2:3)")).toEqual([
      'Sheet2!A1',
      "'My Sheet'!$B$2",
      'A:A',
      '2:3',
    ])
  })

  it('does not take a name that looks like R1C1, a long name or a table column', () => {
    expect(refs('=R2C3+ABCD1+Table1[Col]+A1.5')).toEqual([])
  })

  it('takes a string with no end as text, and no ref after a quote, a bracket or a brace', () => {
    expect(refs('="A1')).toEqual([])
    expect(refs('="a""A1"&B1')).toEqual(['B1'])
    expect(refs("=x'A1+]A1+}A1")).toEqual([])
  })

  it('keeps the text of every token, so the tokens join back to the formula', () => {
    const formula = '=IF(A1>0,"a""b",\'S 2\'!C3)'
    expect(
      scanFormula(formula)
        .map(token => token.text)
        .join(''),
    ).toBe(formula)
  })
})

describe('formulaNames', () => {
  it('lists the names in a formula, not functions, refs, booleans or strings', () => {
    expect(formulaNames('=Tax*A1+SUM(Sales_2026)+TRUE+"Fee"+LET(x,1,x)+tax')).toEqual([
      'Tax',
      'Sales_2026',
      'x',
    ])
  })
})
