import { describe, expect, it } from 'vitest'
import { toXlsx } from '../src/xlsx.ts'
import type { ExportSheet } from '../src/sheet.ts'
import { CellType, loadIronCalc } from './ironcalc.ts'

const day = new Date(Date.UTC(2026, 0, 2))

const sheet: ExportSheet = {
  columns: [
    { id: 'name', header: 'Name', width: 120 },
    { id: 'q1', header: 'Q1', width: 80 },
    { id: 'q2', header: 'Q2', width: 80 },
    { id: 'when', header: 'When', width: 100 },
  ],
  headerGroups: [[{ label: 'Sales', start: 1, span: 2 }]],
  rows: [
    {
      id: 'g',
      level: 0,
      group: true,
      cells: [
        { value: 'East', text: 'East' },
        { value: 30, text: '30' },
        { value: null, text: '' },
        { value: null, text: '' },
      ],
    },
    {
      id: 'a',
      level: 1,
      group: false,
      cells: [
        { value: '=1+1', text: '=1+1' },
        { value: 10, text: '$10.00' },
        { value: true, text: 'true' },
        { value: day, text: '2026-01-02' },
      ],
    },
    {
      id: 'b',
      level: 1,
      group: false,
      cells: [
        { value: '007', text: '007' },
        { value: 20, text: '$20.00' },
        { value: false, text: 'false' },
        { value: null, text: '' },
      ],
    },
  ],
  totals: [
    { value: 'Total', text: 'Total' },
    { value: 30, text: '$30.00' },
    { value: null, text: '' },
    { value: null, text: '' },
  ],
}

describe('toXlsx', () => {
  const ironcalc = loadIronCalc()
  const read = (bytes: Uint8Array) => ironcalc.Model.fromXlsx(bytes, 'x', 'en', 'UTC', 'en')

  it('writes header groups as merged cells, a frozen header and the column widths', () => {
    const book = read(toXlsx(sheet, ironcalc))
    expect(book.getFormattedCellValue(0, 1, 2)).toBe('Sales')
    expect(book.getMergedCells(0)).toEqual([{ row: 1, column: 2, width: 2, height: 1 }])
    expect([1, 2, 3, 4].map(c => book.getFormattedCellValue(0, 2, c))).toEqual([
      'Name',
      'Q1',
      'Q2',
      'When',
    ])
    expect(book.getFrozenRowsCount(0)).toBe(2)
    expect([1, 2, 3, 4].map(c => book.getColumnWidth(0, c))).toEqual([120, 80, 80, 100])
    expect(book.getCellStyle(0, 2, 1).style).toMatchObject({ font: { b: true } })
  })

  it('writes numbers, booleans and dates as typed cells, and text stays text', () => {
    const book = read(toXlsx(sheet, ironcalc))
    expect(book.getCellType(0, 4, 2)).toBe(CellType.number)
    expect(book.getCellContent(0, 4, 2)).toBe('10')
    expect(book.getCellType(0, 4, 3)).toBe(CellType.boolean)
    expect(book.getCellType(0, 4, 4)).toBe(CellType.number)
    expect(book.getFormattedCellValue(0, 4, 4)).toBe('2026-01-02')
    expect(book.getCellType(0, 4, 1)).toBe(CellType.text)
    expect(book.getFormattedCellValue(0, 4, 1)).toBe('=1+1')
    expect(book.getFormattedCellValue(0, 5, 1)).toBe('007')
    expect(book.getCellContent(0, 5, 4)).toBe('')
  })

  it('writes the time of a date, and an invalid date as text', () => {
    const cells = [new Date(Date.UTC(2026, 0, 2, 12)), new Date(NaN)].map(value => ({
      value,
      text: '',
    }))
    const book = read(
      toXlsx(
        {
          columns: sheet.columns.slice(0, 2),
          headerGroups: [],
          rows: [{ id: 'a', level: 0, group: false, cells }],
        },
        ironcalc,
      ),
    )
    expect(book.getFormattedCellValue(0, 2, 1)).toBe('2026-01-02 12:00:00')
    expect(book.getCellType(0, 2, 2)).toBe(CellType.text)
    expect(book.getFormattedCellValue(0, 2, 2)).toBe('Invalid Date')
    expect(book.getFrozenRowsCount(0)).toBe(1)
  })

  it('makes group rows and the totals row bold, after the rows', () => {
    const book = read(toXlsx(sheet, ironcalc))
    expect(book.getCellStyle(0, 3, 1).style).toMatchObject({ font: { b: true } })
    expect(book.getCellStyle(0, 4, 1).style).not.toMatchObject({ font: { b: true } })
    expect(book.getFormattedCellValue(0, 6, 1)).toBe('Total')
    expect(book.getCellContent(0, 6, 2)).toBe('30')
    expect(book.getCellStyle(0, 6, 2).style).toMatchObject({ font: { b: true } })
  })
})
