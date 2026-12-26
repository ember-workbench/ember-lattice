import { describe, expect, it } from 'vitest'
import { parseTsv } from '../src/tsv.ts'

describe('parseTsv', () => {
  it('splits rows on line ends and cells on tabs, and drops the last line end', () => {
    expect(parseTsv('a\tb\r\nc\td\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ])
    expect(parseTsv('one')).toEqual([['one']])
    expect(parseTsv('')).toEqual([])
  })

  it('reads the edges of the text', () => {
    expect(parseTsv('a\t')).toEqual([['a', '']])
    expect(parseTsv('\ta')).toEqual([['', 'a']])
    expect(parseTsv('\n')).toEqual([['']])
    expect(parseTsv('a\rb\r\n\nc')).toEqual([['a'], ['b'], [''], ['c']])
    expect(parseTsv('5" pipe\t"open\tcell')).toEqual([['5" pipe', 'open\tcell']])
    expect(parseTsv('""\t"a"b"c')).toEqual([['', 'ab"c']])
    expect(parseTsv('""')).toEqual([])
  })

  it('reads quoted cells with tabs, line ends and doubled quotes', () => {
    expect(parseTsv('"a\tb"\t"say ""hi"""\n"two\nlines"\tx')).toEqual([
      ['a\tb', 'say "hi"'],
      ['two\nlines', 'x'],
    ])
  })
})
