import { describe, expect, it } from 'vitest'
import { fromTable } from '../src/from-table.ts'
import type { ExportTable, ExportTableColumn, ExportTableRow } from '../src/from-table.ts'

const money = (v: unknown) => `$${Number(v).toFixed(2)}`

function column(id: string, header: string, extra: Partial<ExportTableColumn> = {}) {
  return { id, columnDef: { header }, getSize: () => 80, ...extra } as ExportTableColumn
}

const region = column('region', 'Region')
const q1 = column('q1', 'Q1', {
  columnDef: { header: 'Q1', aggregationFn: 'sum', meta: { lattice: { format: money } } },
  getAggregationValue: () => 30,
})
const q2 = column('q2', 'Q2', { columnDef: { header: () => 'fn', aggregationFn: 'sum' } })
const hidden = column('hidden', 'Hidden')

function row(id: string, values: Record<string, unknown>, extra: Partial<ExportTableRow> = {}) {
  return { id, depth: 0, getValue: (c: string) => values[c], ...extra } as ExportTableRow
}

const rows = [
  row('g', { region: 'East', q1: 30 }, { getIsGrouped: () => true }),
  row('a', { region: 'East', q1: 10, q2: new Date(Date.UTC(2026, 0, 2)) }, { depth: 1 }),
  row('b', { region: 'East', q1: 20, q2: null }, { depth: 1, getIsSelected: () => true }),
]

const table: ExportTable = {
  getHeaderGroups: () => [
    {
      headers: [
        { colSpan: 1, isPlaceholder: true, column: region },
        { colSpan: 2, isPlaceholder: false, column: column('sales', 'Sales') },
      ],
    },
    {
      headers: [region, q1, q2].map(c => ({ colSpan: 1, isPlaceholder: false, column: c })),
    },
  ],
  getVisibleLeafColumns: () => [region, q1, q2],
  getAllLeafColumns: () => [region, q1, hidden, q2],
  getRowModel: () => ({ rows }),
}

describe('fromTable', () => {
  it('reads the visible leaf columns, the header groups and the rows in display order', () => {
    const sheet = fromTable(table)
    expect(sheet.columns).toEqual([
      { id: 'region', header: 'Region', width: 80 },
      { id: 'q1', header: 'Q1', width: 80 },
      { id: 'q2', header: 'q2', width: 80 },
    ])
    expect(sheet.headerGroups).toEqual([[{ label: 'Sales', start: 1, span: 2 }]])
    expect(sheet.rows.map(r => [r.id, r.level, r.group])).toEqual([
      ['g', 0, true],
      ['a', 1, false],
      ['b', 1, false],
    ])
    expect(sheet.rows[1]!.cells.map(c => c.value)).toEqual([
      'East',
      10,
      new Date(Date.UTC(2026, 0, 2)),
    ])
    expect(sheet.rows[2]!.cells[2]).toEqual({ value: null, text: '' })
    expect(sheet.totals).toBeUndefined()
  })

  it('uses `meta.lattice.format` for the text when `formatted` is on (the default)', () => {
    expect(fromTable(table).rows[1]!.cells[1]).toEqual({ value: 10, text: '$10.00' })
    expect(fromTable(table, { formatted: false }).rows[1]!.cells[1]).toEqual({
      value: 10,
      text: '10',
    })
    expect(fromTable(table).rows[1]!.cells[2]!.text).toBe('2026-01-02T00:00:00.000Z')
  })

  it('gives an invalid date a text, and does not stop the export', () => {
    const invalid = new Date(NaN)
    const bad: ExportTable = {
      ...table,
      getRowModel: () => ({ rows: [row('x', { region: 'West', q1: 1, q2: invalid })] }),
    }
    expect(fromTable(bad).rows[0]!.cells[2]).toEqual({ value: invalid, text: 'Invalid Date' })
  })

  it('takes all the leaf columns with `visibleOnly: false`, and the selected rows only', () => {
    const sheet = fromTable(table, { visibleOnly: false, selectedOnly: true })
    expect(sheet.columns.map(c => c.id)).toEqual(['region', 'q1', 'hidden', 'q2'])
    expect(sheet.headerGroups).toEqual([])
    expect(sheet.rows.map(r => r.id)).toEqual(['b'])
  })

  it('adds a totals row from the column aggregations', () => {
    expect(fromTable(table, { totals: true }).totals).toEqual([
      { value: null, text: '' },
      { value: 30, text: '$30.00' },
      { value: null, text: '' },
    ])
  })
})
