import { describe, expect, it } from 'vitest'
import {
  calculatedColumnsFeature,
  compileExpression,
  constructTable,
  evaluateExpression,
  ExpressionError,
} from '../../../../src/index.ts'
import { testFeatures } from '../../../fixtures/features.ts'

const run = (text: string, values: Record<string, unknown> = {}) => {
  const compiled = compileExpression(text)
  return compiled instanceof ExpressionError
    ? compiled
    : evaluateExpression(compiled, ref =>
        Object.hasOwn(values, ref) ? values[ref] : new ExpressionError('#REF!'),
      )
}
const code = (v: unknown) => (v instanceof ExpressionError ? v.code : v)

describe('compileExpression and evaluateExpression', () => {
  it('does arithmetic with precedence, parentheses and unary minus', () => {
    expect(run('1 + 2 * 3')).toBe(7)
    expect(run('(1 + 2) * 3')).toBe(9)
    expect(run('-2 * -3 - 1')).toBe(5)
    expect(run('10 / 4')).toBe(2.5)
    expect(run('price * qty', { price: 2.5, qty: 4 })).toBe(10)
    expect(run('[unit price] * 2', { 'unit price': 3 })).toBe(6)
  })

  it('has IF, ROUND, ABS, MIN, MAX and CONCAT', () => {
    expect(run('IF(qty > 3, "bulk", "single")', { qty: 4 })).toBe('bulk')
    expect(run('if(qty >= 5, 1, 0)', { qty: 4 })).toBe(0)
    expect(run('ROUND(2.345, 2)')).toBe(2.35)
    expect(run('ROUND(2.5)')).toBe(3)
    expect(run('ABS(0 - 3)')).toBe(3)
    expect(run('MIN(4, 2, 9) + MAX(1, 7)')).toBe(9)
    expect(run('CONCAT(first, " ", last, 2)', { first: 'Ann', last: 'Lee' })).toBe('Ann Lee2')
    expect(run('a = "x"', { a: 'x' })).toBe(true)
    expect(run('a <> 1', { a: 1 })).toBe(false)
  })

  it('gives error values, never an exception', () => {
    expect(code(run('1 / 0'))).toBe('#DIV/0!')
    expect(code(run('nope + 1'))).toBe('#REF!')
    expect(code(run('"a" * 2'))).toBe('#VALUE!')
    expect(code(run('FOO(1)'))).toBe('#NAME?')
    expect(code(run('1 +'))).toBe('#PARSE!')
    expect(code(run('(1'))).toBe('#PARSE!')
    expect(code(run('1 ; 2'))).toBe('#PARSE!')
    expect(code(run('IF(1)'))).toBe('#PARSE!')
    expect(code(run('('.repeat(500) + '1' + ')'.repeat(500)))).toBe('#PARSE!')
    // An error in a branch that IF does not take has no effect.
    expect(run('IF(1 > 0, 1, 1 / 0)')).toBe(1)
    // A blank value is zero in arithmetic.
    expect(run('a + 1', { a: null })).toBe(1)
  })

  it('compares two dates by time', () => {
    // Friday and Monday: as text, "Fri" is before "Mon"
    const [start, end] = [new Date('2026-01-05T12:00Z'), new Date('2026-01-09T12:00Z')]
    expect(run('start < end', { start, end })).toBe(true)
    expect(run('start >= end', { start, end })).toBe(false)
    expect(run('start = end', { start, end: new Date(start) })).toBe(true)
  })

  it('evaluates a long sum', () => {
    expect(run(Array.from({ length: 5000 }, () => '1').join('+'))).toBe(5000)
  })

  it('rounds large numbers and a large number of digits', () => {
    expect(run('ROUND(a)', { a: 4503599627370497 })).toBe(4503599627370497)
    expect(run('ROUND(1.5, 400)')).toBe(1.5)
    expect(run('ROUND(1.5, 0 - 400)')).toBe(0)
  })

  it('cannot reach JavaScript: names are only column refs and the six functions', () => {
    expect(code(run('constructor'))).toBe('#REF!')
    expect(code(run('__proto__ + 1'))).toBe('#REF!')
    expect(code(run('alert(1)'))).toBe('#NAME?')
  })
})

describe('calculatedColumnsFeature', () => {
  const features = testFeatures({ calculatedColumnsFeature })
  const data = [
    { price: 2, qty: 3, name: 'a' },
    { price: 5, qty: 0, name: 'b' },
  ]
  const table = () =>
    constructTable({
      features,
      data,
      columns: [
        { accessorKey: 'price' },
        { accessorKey: 'qty' },
        { accessorFn: row => row.name.toUpperCase(), id: 'label' },
        { id: 'total', expression: 'price * qty' },
        { id: 'each', expression: 'total / qty' },
        { id: 'tag', expression: 'CONCAT(label, "-", total)' },
        { id: 'loop', expression: 'loop2 + 1' },
        { id: 'loop2', expression: 'loop * 2' },
        { id: 'self', expression: 'self' },
      ],
    })
  const values = (id: string) =>
    table()
      .getCoreRowModel()
      .rows.map(r => code(r.getValue(id)))

  it('evaluates the expression for each row, over other columns', () => {
    expect(values('total')).toEqual([6, 0])
    expect(values('tag')).toEqual(['A-6', 'B-0'])
  })

  it('uses calculated columns in other expressions, and shows errors as values', () => {
    expect(values('each')).toEqual([2, '#DIV/0!'])
    expect(values('loop')).toEqual(['#CYCLE!', '#CYCLE!'])
    expect(values('self')).toEqual(['#CYCLE!', '#CYCLE!'])
  })
})
