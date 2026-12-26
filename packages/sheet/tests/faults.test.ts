import { createCache, getValue } from '@glimmer/tracking/primitives/cache'
import { describe, expect, it } from 'vitest'
import { FakeEngine } from './fake-engine.ts'
import { Workbook } from '../src/index.ts'
import type { ConditionalRule, WorkbookDoc } from '../src/index.ts'

const at = (row: string, col: string) => ({ row, col })
const area = (r0: string, c0: string, r1 = r0, c1 = c0) => ({ start: at(r0, c0), end: at(r1, c1) })

async function setup(doc: Partial<WorkbookDoc> = {}, locale?: string) {
  const engine = new FakeEngine()
  const book = new Workbook(engine, { locale })
  const sheet = (id: string) => ({
    id,
    name: id === 's1' ? 'Main' : 'Data',
    rows: ['r1', 'r2', 'r3', 'r4'],
    cols: ['c1', 'c2'],
    cells: [],
  })
  await book.load({ sheets: [sheet('s1'), sheet('s2')], ...doc })
  return { book, engine, s1: book.sheet('s1') }
}

describe('Workbook: the text of the editor', () => {
  it.each([123_456_789_012, 1_234_567_890, 0.123_456_789_012_3, -2.5, 1e21])(
    'gives the full value of %d, so an edit with no change keeps it',
    async value => {
      const { book, s1 } = await setup({}, 'de-DE')
      await book.apply([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value }])
      await book.setInput('s1', 'r1', 'c1', book.formulaText('s1', 'r1', 'c1'))
      expect(s1.cell('r1', 'c1')?.value).toBe(value)
    },
  )
})

describe('Workbook: list validation', () => {
  it('takes an option that reads as a boolean or a number', async () => {
    const { book } = await setup()
    await book.apply([
      {
        type: 'addValidation',
        sheet: 's1',
        validation: {
          id: 'l',
          range: area('r1', 'c1'),
          rule: { kind: 'list', values: ['TRUE', 'FALSE', '1.0'] },
        },
      },
    ])
    for (const option of ['TRUE', 'FALSE', '1.0']) {
      expect(await book.setInput('s1', 'r1', 'c1', option)).toEqual({ ok: true })
    }
    expect(await book.setInput('s1', 'r1', 'c1', '2')).toMatchObject({ ok: false })
  })
})

describe('Workbook: replace', () => {
  it('puts the replacement in as it is, also with a dollar sign', async () => {
    const { book, s1 } = await setup()
    await book.setInput('s1', 'r1', 'c1', 'EUR 5')
    await book.replace('EUR', "$$ $& $'")
    expect(s1.cell('r1', 'c1')?.value).toBe("$$ $& $' 5")
  })

  it('changes nothing for an empty query', async () => {
    const { book, s1 } = await setup()
    await book.setInput('s1', 'r1', 'c1', 'abc')
    expect(await book.replace('', 'x')).toBe(0)
    expect(s1.cell('r1', 'c1')?.value).toBe('abc')
  })

  it('does not count or write a cell with a match only in the shown text', async () => {
    const { book, engine } = await setup()
    await book.apply([
      { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 1234 },
      { type: 'setFormat', range: { sheet: 's1', ...area('r1', 'c1') }, format: '#,##0' },
    ])
    const before = engine.applied.length
    expect(await book.replace(',', '.')).toBe(0)
    expect(engine.applied.length).toBe(before)
  })
})

describe('Workbook: styles and names', () => {
  it('gives a new style an ID that the doc does not use', async () => {
    const { book } = await setup({ styles: { st2: { italic: true } } })
    const id = book.styleId({ bold: true })
    expect(book.styles.get('st2')).toEqual({ italic: true })
    expect(book.styles.get(id)).toEqual({ bold: true })
  })

  it('reads and writes a name such as constructor or __proto__', async () => {
    const { book } = await setup()
    expect(book.nameText('constructor')).toBeUndefined()
    await book.defineName('__proto__', 'Main!$A$1')
    expect(book.nameText('__proto__')).toBe('Main!$A$1')
  })
})

describe('Workbook: conditional formats', () => {
  const rule = (formula: string): ConditionalRule => ({
    id: 'f',
    kind: 'formula',
    formula,
    range: area('r1', 'c1', 'r4'),
    style: { bold: true },
  })

  it('moves the formula of a rule when its first row goes', async () => {
    const { book, engine } = await setup()
    await book.apply([
      { type: 'addRule', sheet: 's1', rule: rule('={{$c2,r1}}>SUM({{$c1,$r1:$c1,$r4}})') },
      { type: 'deleteRows', sheet: 's1', ids: ['r1'] },
    ])
    await book.conditionalFormat('s1', 'r3', 'c1')
    expect(engine.evaluated.at(-1)).toEqual(['s1', '={{$c2,r3}}>SUM({{$c1,$r2:$c1,$r4}})'])
  })

  it('shrinks a range on another sheet in a rule and in a validation', async () => {
    const { book } = await setup()
    const formula = '=SUM({{s2!$c1,$r1:$c1,$r4}})>1'
    await book.apply([
      { type: 'addRule', sheet: 's1', rule: rule(formula) },
      {
        type: 'addValidation',
        sheet: 's1',
        validation: { id: 'v', range: area('r1', 'c1'), rule: { kind: 'formula', formula } },
      },
      { type: 'deleteRows', sheet: 's2', ids: ['r4'] },
    ])
    const shrunk = { formula: '=SUM({{s2!$c1,$r1:$c1,$r3}})>1' }
    const { rules, validations } = book.sheet('s1')
    expect(rules[0]).toMatchObject(shrunk)
    expect(validations[0]!.rule).toMatchObject(shrunk)
  })

  it('gives a color scale over 200,000 cells', async () => {
    const rows = Array.from({ length: 200_000 }, (_, i) => `r${i}`)
    const cells = rows.map((row, i) => ({ row, col: 'c1', value: i }))
    const { book } = await setup({
      sheets: [
        {
          id: 's1',
          name: 'Main',
          rows,
          cols: ['c1'],
          cells,
          rules: [
            {
              id: 'c',
              kind: 'colorScale',
              min: '#000000',
              max: '#ffffff',
              range: area('r0', 'c1', 'r199999'),
            },
          ],
        },
      ],
    })
    expect(await book.conditionalFormat('s1', 'r199999', 'c1')).toEqual({ fill: '#ffffff' })
  })
})

describe('Workbook: find', () => {
  it('does not give a cell of a row that is gone', async () => {
    const { book, engine } = await setup()
    // The engine reports a value that it read before the delete.
    engine.next = [{ sheet: 's1', row: 'r1', col: 'c1', value: 'late' }]
    await book.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r1'] }])
    expect(book.find('late')).toEqual([])
  })
})

describe('Workbook: reads of a formula rule', () => {
  it('reads again when a cell of the formula changes', async () => {
    const { book } = await setup()
    const rule = (id: string, formula: string): ConditionalRule => ({
      id,
      kind: 'formula',
      formula,
      range: area('r1', 'c1', 'r4'),
      style: { bold: true },
    })
    await book.apply([
      { type: 'addRule', sheet: 's1', rule: rule('a', '={{$c2,r1}}>5') },
      { type: 'addRule', sheet: 's1', rule: rule('b', '=SUM({{s2!$c1,$r1:$c1,$r2}})>5') },
    ])
    let runs = 0
    const reader = createCache(() => {
      runs++
      void book.conditionalFormat('s1', 'r3', 'c1')
    })
    const runsAfter = async (sheet: string, row: string, col: string) => {
      await book.apply([{ type: 'setCell', sheet, row, col, value: runs }])
      getValue(reader)
      return runs
    }
    getValue(reader)
    expect(await runsAfter('s1', 'r2', 'c2')).toBe(1)
    expect(await runsAfter('s1', 'r3', 'c2')).toBe(2)
    expect(await runsAfter('s2', 'r2', 'c1')).toBe(3)
  })
})
