// The number of rows of a paste: the same count as `parseTsv` of `@ember-lattice/editing`.
import { describe, expect, it } from 'vitest'
import { tsvRowCount } from '../src/grid/clipboard.ts'

describe('tsvRowCount', () => {
  it.each([
    ['', 0],
    ['a', 1],
    ['a\tb', 1],
    ['a\nb', 2],
    ['a\nb\n', 2],
    ['a\r\nb\rc', 3],
    ['"a\nb"\tc', 1],
    ['"a ""b""\nc"\nd', 2],
    ['5" pipe\n6" pipe', 2],
    ['a\n\nb', 3],
    ['a\n\t', 2],
    ['"open\nend', 1],
  ])('%j has %i rows', (text, count) => {
    expect(tsvRowCount(text)).toBe(count)
  })
})
