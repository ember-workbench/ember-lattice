import { describe, expect, it } from 'vitest'
import {
  callAt,
  canPoint,
  closeBrackets,
  functionAt,
  nameAt,
  pointRef,
  refTokens,
} from '../src/surface/formula-text.ts'

/** `|` is the caret; two of them are the ends of a selection. */
function at(marked: string): [string, number, number] {
  const start = marked.indexOf('|')
  const end = marked.lastIndexOf('|')
  return [marked.replaceAll('|', ''), start, end === start ? start : end - 1]
}

/** The text with no `|`, and the place of the caret. */
function caretIn(marked: string): [string, number] {
  const [text, caret] = at(marked)
  return [text, caret]
}

describe('canPoint', () => {
  it.each(['=|', '=SUM(|', '=SUM(|)', '=SUM(A1,|', '=A1+|', '=A1 + |', '=A1;|', '=-|', '=B2:|'])(
    'takes a ref at %s',
    marked => expect(canPoint(...at(marked))).toBe(true),
  )

  it.each(['=A1&"x"&|', '=IF(|,1)', '=SUM(|A1|)', '="a""b"&|', '="合計"&|'])(
    'takes a ref at %s',
    marked => expect(canPoint(...at(marked))).toBe(true),
  )

  it.each([
    '|',
    'text|',
    '|=',
    '=A1|',
    '=SUM(A1)|',
    '=SUM(|A1)',
    '="a(|',
    '=12|',
    '=合計|',
    'a(|',
    '=A1&"x"|',
  ])('takes no ref at %s', marked => expect(canPoint(...at(marked))).toBe(false))
})

describe('closeBrackets', () => {
  it.each([
    ['=SUM(B2:B4', '=SUM(B2:B4)'],
    ['=IF(SUM(A1', '=IF(SUM(A1))'],
    ['=SUM(A1)', '=SUM(A1)'],
    ['=")("&LEFT("(",1', '=")("&LEFT("(",1)'],
    ["='Q1 (new)'!A1", "='Q1 (new)'!A1"],
    ['="open(', '="open('],
    ['=A1)', '=A1)'],
    ['a note (draft', 'a note (draft'],
  ])('%s becomes %s', (text, closed) => expect(closeBrackets(text)).toBe(closed))
})

describe('pointRef', () => {
  it('names a cell, a range and a range that was dragged backwards', () => {
    expect(pointRef({ row: 1, col: 1 }, { row: 1, col: 1 })).toBe('B2')
    expect(pointRef({ row: 1, col: 1 }, { row: 3, col: 1 })).toBe('B2:B4')
    expect(pointRef({ row: 3, col: 27 }, { row: 1, col: 0 })).toBe('A2:AB4')
  })

  it('names a range in one row', () => {
    expect(pointRef({ row: 1, col: 1 }, { row: 1, col: 3 })).toBe('B2:D2')
  })
})

describe('functionAt', () => {
  it.each([
    ['', '=SUM(|'],
    ['12|', '=SUM(|'],
    ['=|', '=SUM(|'],
    ['=A1+|', '=A1+SUM(|'],
    ['=A1|', '=A1+SUM(|'],
    ['=ROUND(|,2)', '=ROUND(SUM(|,2)'],
    ['=SU|', '=SUM(|'],
    ['=Tax|', '=Tax+SUM(|'],
    ['="a|"', '="a"+SUM(|'],
  ])('%s with SUM becomes %s', (before, after) => {
    const [text, start, end] = at(before.includes('|') ? before : `${before}|`)
    const next = functionAt({ text, start, end }, 'SUM')
    expect(`${next.text.slice(0, next.start)}|${next.text.slice(next.start)}`).toBe(after)
  })
})

describe('refTokens', () => {
  it('gives the same color to the same cells, and joins back to the text', () => {
    const text = '=SUM(B2:B4,$A$1)*A1&"C3"'
    const tokens = refTokens(text)
    expect(tokens.map(t => t.text).join('')).toBe(text)
    expect(tokens.filter(t => t.color).map(t => [t.text, t.start, t.color])).toEqual([
      ['B2:B4', 5, 1],
      ['$A$1', 11, 2],
      ['A1', 17, 2],
    ])
  })

  it('keeps plain text as one part with no ref', () => {
    expect(refTokens('A1 and B2')).toEqual([{ text: 'A1 and B2', start: 0 }])
  })
})

describe('nameAt', () => {
  it.each([
    ['=S|', 'S'],
    ['=AVER|', 'AVER'],
    ['=1+AVER|', 'AVER'],
    ['=IF(A1,su|', 'su'],
    ['=SU|+1', 'SU'],
  ])('the name at the caret of %s is %s', (marked, name) => {
    expect(nameAt(...caretIn(marked))).toBe(name)
  })

  it.each(['SU|', '=|', '=SUM(1+|', '="SU|', '="a"|', '="a"SU|', '=$A|', '=Sheet1!A|'])(
    'there is no name at the caret of %s',
    marked => expect(nameAt(...caretIn(marked))).toBeNull(),
  )
})

describe('callAt', () => {
  it.each([
    ['=IF(|', 'IF'],
    ['=IF(SUM(|', 'SUM'],
    ['=IF(SUM(A1),|', 'IF'],
    ['=IF(SUM((A1+1)*2),|', 'IF'],
  ])('the caret of %s is in %s', (marked, name) => {
    expect(callAt(...caretIn(marked))).toBe(name)
  })

  it.each(['SUM(|', '=SUM+|', '=SUM(A1)|', '=SUM("a|', '=(|'])(
    'the caret of %s is in no call',
    marked => expect(callAt(...caretIn(marked))).toBeNull(),
  )

  it('reads a very long word in linear time', () => {
    const text = `=${'a'.repeat(32_000)}_(`
    const start = performance.now()
    expect(callAt(text, text.length)).toBeNull()
    expect(performance.now() - start).toBeLessThan(500)
  })

  it('does not count the brackets in strings and in sheet names', () => {
    expect(callAt(`=IF("SUM(", `, 12)).toBe('IF')
    expect(callAt(`=SUM('MAX('!A1,`, 15)).toBe('SUM')
  })
})

describe('quotes in a sheet name', () => {
  it('a complete name permits a ref after it, and an open name does not', () => {
    const complete = `='5" pipe'!A1+`
    const open = `='Q1 (`
    expect(canPoint(complete, complete.length, complete.length)).toBe(true)
    expect(canPoint(open, open.length, open.length)).toBe(false)
  })
})
