import { describe, expect, it } from 'vitest'
import { fillSeries } from '../src/series.ts'

describe('fillSeries', () => {
  it('copies one number, and extends two numbers by their step', () => {
    expect(fillSeries([5], 3)).toEqual([5, 5, 5])
    expect(fillSeries([1, 3], 3)).toEqual([5, 7, 9])
    expect(fillSeries([10, 8], 2)).toEqual([6, 4])
  })

  it('extends ISO dates and Date values by days', () => {
    expect(fillSeries(['2026-01-30'], 3)).toEqual(['2026-01-31', '2026-02-01', '2026-02-02'])
    expect(fillSeries(['2026-01-01', '2026-01-08'], 1)).toEqual(['2026-01-15'])
    const next = fillSeries([new Date(Date.UTC(2026, 0, 1))], 1)[0]
    expect(next).toEqual(new Date(Date.UTC(2026, 0, 2)))
  })

  it('extends text with a trailing number, and keeps its zero padding', () => {
    expect(fillSeries(['Item 1'], 2)).toEqual(['Item 2', 'Item 3'])
    expect(fillSeries(['Q08', 'Q10'], 2)).toEqual(['Q12', 'Q14'])
  })

  it('counts up again after zero, as a spreadsheet does', () => {
    expect(fillSeries(['A3', 'A2'], 4)).toEqual(['A1', 'A0', 'A1', 'A2'])
    expect(fillSeries(['A002', 'A001'], 3)).toEqual(['A000', 'A001', 'A002'])
  })

  it('goes below zero for text that is only a number', () => {
    expect(fillSeries(['2', '1'], 3)).toEqual(['0', '-1', '-2'])
    expect(fillSeries(['-2', '-1'], 3)).toEqual(['0', '1', '2'])
    expect(fillSeries(['-5'], 2)).toEqual(['-6', '-7'])
    expect(fillSeries(['02', '01'], 2)).toEqual(['00', '-01'])
  })

  it('gives no wrong number for an amount as text that goes below zero', () => {
    expect(fillSeries([' 2', ' 1'], 3)).toEqual([' 0', ' -1', ' -2'])
    expect(fillSeries(['$2', '$1'], 2)).toEqual(['$0', '$-1'])
    expect(fillSeries([' -2', ' -1'], 2)).toEqual([' 0', ' 1'])
    // Not `1.1` and not `1,001`: they look right. This text is no number, so a schema refuses it.
    expect(fillSeries(['1.2', '1.1'], 2)).toEqual(['1.0', '1.-1'])
    expect(fillSeries(['USD 1,002', 'USD 1,001'], 2)).toEqual(['USD 1,000', 'USD 1,-001'])
    expect(fillSeries(['1.8', '1.9'], 2)).toEqual(['1.10', '1.11'])
    expect(fillSeries(['2026-2', '2026-1'], 2)).toEqual(['2026-0', '2026-1'])
    expect(fillSeries(['#2', '#1'], 2)).toEqual(['#0', '#1'])
  })

  it('repeats a text with a number that is too large to count exactly', () => {
    const serial = 'SN12345678901234567890'
    expect(fillSeries([serial], 2)).toEqual([serial, serial])
  })

  it('repeats other values in order', () => {
    expect(fillSeries(['a', 'b'], 5)).toEqual(['a', 'b', 'a', 'b', 'a'])
    expect(fillSeries([true, null], 3)).toEqual([true, null, true])
    expect(fillSeries([], 2)).toEqual([])
  })
})
