import { createCache, getValue } from '@glimmer/tracking/primitives/cache'
import { describe, expect, it } from 'vitest'
import { latticeLocale } from '@ember-lattice/core'
import type { WorkbookDoc } from '../src/index.ts'
import { Workbook } from '../src/index.ts'
import { FakeEngine } from './fake-engine.ts'

const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`)

const doc = (): WorkbookDoc => ({
  sheets: [
    {
      id: 's1',
      name: 'Sheet1',
      rows: ids('r', 5),
      cols: ids('c', 3),
      cells: [
        { row: 'r1', col: 'c1', value: 2 },
        { row: 'r2', col: 'c1', value: 3, format: '0.00' },
        { row: 'r3', col: 'c1', formula: '=SUM({{c1,r1:c1,r2}})' },
      ],
    },
    { id: 's2', name: 'Data', rows: ids('q', 2), cols: ids('k', 2), cells: [] },
  ],
})

async function setup() {
  const engine = new FakeEngine()
  engine.initial = [{ sheet: 's1', row: 'r3', col: 'c1', value: 5 }]
  const book = new Workbook(engine)
  await book.load(doc())
  return { engine, book, s1: book.sheet('s1') }
}

describe('Workbook: cells and reactivity', () => {
  it('loads the sheets, sends the doc to the engine and takes the first values', async () => {
    const { engine, book, s1 } = await setup()
    expect(book.sheets.map(s => s.name)).toEqual(['Sheet1', 'Data'])
    expect(engine.loaded?.sheets[0]?.cells).toHaveLength(3)
    expect(s1.cell('r3', 'c1')?.computed).toBe(5)
    expect(s1.cellCount).toBe(3)
  })

  it('re-runs only the reader of the cell that changes', async () => {
    const { book, engine, s1 } = await setup()
    let runs = 0
    const a = createCache(() => {
      runs++
      return s1.cell('r1', 'c1')?.computed
    })
    expect(getValue(a)).toBe(2)
    await book.apply([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c2', value: 9 }])
    getValue(a)
    expect(runs).toBe(1)
    engine.next = [{ sheet: 's1', row: 'r1', col: 'c1', value: 4 }]
    await book.apply([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 4 }])
    expect(getValue(a)).toBe(4)
    expect(runs).toBe(2)
  })

  it('re-runs the reader of an empty cell when a value appears there', async () => {
    const { book, s1 } = await setup()
    const empty = createCache(() => s1.cell('r5', 'c3')?.value)
    expect(getValue(empty)).toBeUndefined()
    await book.apply([{ type: 'setCell', sheet: 's1', row: 'r5', col: 'c3', value: 'x' }])
    expect(getValue(empty)).toBe('x')
  })

  it('shows a value at once and the computed value when the engine answers', async () => {
    const { book, engine, s1 } = await setup()
    engine.next = [{ sheet: 's1', row: 'r3', col: 'c1', value: 10 }]
    const done = book.apply([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 7 }])
    expect(s1.cell('r1', 'c1')?.value).toBe(7)
    expect(s1.cell('r3', 'c1')?.computed).toBe(5)
    await done
    expect(s1.cell('r3', 'c1')?.computed).toBe(10)
  })

  it('keeps the engine value of a formula set after a plain value in the same batch', async () => {
    const { book, s1 } = await setup()
    // The formula gives 5 again, the last value the engine read, so the engine reports no change.
    await book.apply([
      { type: 'setCell', sheet: 's1', row: 'r3', col: 'c1', value: 9 },
      { type: 'setCell', sheet: 's1', row: 'r3', col: 'c1', formula: '=SUM({{c1,r1:c1,r2}})' },
    ])
    expect(s1.cell('r3', 'c1')?.computed).toBe(5)
  })
})

describe('Workbook: input, refs and structure', () => {
  it('stores typed formulas by ID and shows them in A1', async () => {
    const { book, engine, s1 } = await setup()
    expect(await book.setInput('s1', 'r4', 'c2', '=A1+Data!B2')).toEqual({ ok: true })
    expect(s1.cell('r4', 'c2')?.formula).toBe('={{c1,r1}}+{{s2!k2,q2}}')
    expect(engine.applied.at(-1)?.[0]).toMatchObject({ formula: '={{c1,r1}}+{{s2!k2,q2}}' })
    await book.setInput('s1', 'r4', 'c3', '12.5')
    await book.setInput('s1', 'r5', 'c3', 'TRUE')
    await book.setInput('s1', 'r5', 'c2', 'hello')
    expect([s1.cell('r4', 'c3')?.value, s1.cell('r5', 'c3')?.value]).toEqual([12.5, true])
    expect(s1.cell('r5', 'c2')?.value).toBe('hello')
  })

  it('keeps formulas on their cells when rows move, and shrinks ranges on delete', async () => {
    const { book, s1 } = await setup()
    await book.apply([{ type: 'insertRows', sheet: 's1', ids: ['n1'], before: 'r1' }])
    expect(s1.rows.slice(0, 2)).toEqual(['n1', 'r1'])
    expect(book.formulaText('s1', 'r3', 'c1')).toBe('=SUM(A2:A3)')
    await book.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r2'] }])
    expect(s1.cell('r2', 'c1')).toBeUndefined()
    expect(book.formulaText('s1', 'r3', 'c1')).toBe('=SUM(A2:A2)')
  })

  it('updates cross-sheet formula text when a sheet gets a new name', async () => {
    const { book } = await setup()
    await book.setInput('s1', 'r4', 'c1', '=Data!A1')
    await book.apply([{ type: 'renameSheet', id: 's2', name: 'Input' }])
    expect(book.formulaText('s1', 'r4', 'c1')).toBe('=Input!A1')
  })

  it('adds and removes sheets', async () => {
    const { book } = await setup()
    await book.apply([{ type: 'addSheet', id: 's3', name: 'New', rows: ['x1'], cols: ['y1'] }])
    expect(book.sheets.map(s => s.id)).toEqual(['s1', 's2', 's3'])
    await book.apply([{ type: 'removeSheet', id: 's2' }])
    expect(book.sheets.map(s => s.id)).toEqual(['s1', 's3'])
  })

  it('keeps frozen panes, merges and notes as state', async () => {
    const { book, s1 } = await setup()
    const range = { start: { row: 'r1', col: 'c1' }, end: { row: 'r2', col: 'c2' } }
    await book.apply([
      { type: 'freeze', sheet: 's1', rows: 1, cols: 2 },
      { type: 'merge', range: { sheet: 's1', ...range } },
      { type: 'setNote', sheet: 's1', row: 'r1', col: 'c1', note: 'Check this' },
    ])
    expect(s1.frozen).toEqual({ rows: 1, cols: 2 })
    expect(s1.mergeAt('r2', 'c2')).toEqual(range)
    expect(s1.mergeAt('r3', 'c1')).toBeUndefined()
    expect(s1.cell('r1', 'c1')?.note).toBe('Check this')
    await book.apply([{ type: 'unmerge', range: { sheet: 's1', ...range } }])
    expect(s1.merges).toEqual([])
  })

  it('keeps column widths and row heights, clamped and rounded, and null goes back to the default', async () => {
    const { book, engine, s1 } = await setup()
    expect(s1.colSizes).toEqual({})
    expect(s1.rowSizes).toEqual({})
    await book.apply([
      { type: 'resizeCols', sheet: 's1', sizes: { c1: 150.5, c2: 5, c3: 99_999 } },
      { type: 'resizeRows', sheet: 's1', sizes: { r1: 40.4, r2: 1, r3: 9_999 } },
    ])
    expect(s1.colSizes).toEqual({ c1: 151, c2: 20, c3: 2000 })
    expect(s1.rowSizes).toEqual({ r1: 40, r2: 16, r3: 400 })
    await book.apply([{ type: 'resizeCols', sheet: 's1', sizes: { c2: null, c1: 120 } }])
    expect(s1.colSizes).toEqual({ c1: 120, c3: 2000 })
    // Sizes are model state only: the engine does not see them.
    expect(engine.applied.flat().map(op => op.type)).not.toContain('resizeCols')
  })

  it('drops the size of a deleted row or column', async () => {
    const { book, s1 } = await setup()
    await book.apply([
      { type: 'resizeCols', sheet: 's1', sizes: { c1: 150, c2: 60 } },
      { type: 'resizeRows', sheet: 's1', sizes: { r1: 40 } },
      { type: 'deleteCols', sheet: 's1', ids: ['c1'] },
      { type: 'deleteRows', sheet: 's1', ids: ['r1'] },
    ])
    expect(s1.colSizes).toEqual({ c2: 60 })
    expect(s1.rowSizes).toEqual({})
  })

  it('loads sizes from the doc, and a doc without sizes', async () => {
    const book = new Workbook(new FakeEngine())
    const data = doc()
    data.sheets[0]!.colSizes = { c1: 150, c2: 1 }
    data.sheets[0]!.rowSizes = { r2: 50 }
    await book.load(data)
    expect(book.sheet('s1').colSizes).toEqual({ c1: 150, c2: 20 })
    expect(book.sheet('s1').rowSizes).toEqual({ r2: 50 })
    expect(book.sheet('s2').colSizes).toEqual({})
  })

  it('defines named ranges by ID and shows them in A1', async () => {
    const { book, engine } = await setup()
    await book.defineName('Rate', 'Data!$A$1')
    expect(book.names).toEqual({ Rate: '{{s2!$k1,$q1}}' })
    expect(book.nameText('Rate')).toBe('Data!$A$1')
    expect(engine.applied.at(-1)).toEqual([
      { type: 'setName', name: 'Rate', ref: '{{s2!$k1,$q1}}' },
    ])
  })
})

describe('Workbook: formats and styles', () => {
  it('shows a cell with its number format', async () => {
    const { book } = await setup()
    expect(book.display('s1', 'r2', 'c1')).toEqual({ text: '3.00' })
    await book.apply([
      {
        type: 'setFormat',
        range: { sheet: 's1', start: { row: 'r1', col: 'c1' }, end: { row: 'r1', col: 'c1' } },
        format: '0%',
      },
    ])
    expect(book.display('s1', 'r1', 'c1').text).toBe('200%')
  })

  it('shares one style ID between cells with the same style', async () => {
    const { book, s1 } = await setup()
    const range = { sheet: 's1', start: { row: 'r1', col: 'c1' }, end: { row: 'r2', col: 'c2' } }
    await book.apply([{ type: 'setStyle', range, style: { bold: true } }])
    const id = s1.cell('r1', 'c1')?.style
    expect(id).toBeDefined()
    expect(s1.cell('r2', 'c2')?.style).toBe(id)
    expect(book.styles.get(id!)).toEqual({ bold: true })
  })
})

describe('Workbook: conditional formats', () => {
  const range = { start: { row: 'r1', col: 'c1' }, end: { row: 'r3', col: 'c1' } }

  it('applies a value rule', async () => {
    const { book } = await setup()
    await book.apply([
      {
        type: 'addRule',
        sheet: 's1',
        rule: { id: 'v', range, kind: 'value', op: '>', value: 2, style: { fill: '#f00' } },
      },
    ])
    expect(await book.conditionalFormat('s1', 'r2', 'c1')).toEqual({ style: { fill: '#f00' } })
    expect(await book.conditionalFormat('s1', 'r1', 'c1')).toEqual({})
  })

  it('gives a color scale color and a data bar length', async () => {
    const { book } = await setup()
    await book.apply([
      {
        type: 'addRule',
        sheet: 's1',
        rule: { id: 'c', range, kind: 'colorScale', min: '#000000', max: '#ffffff' },
      },
      { type: 'addRule', sheet: 's1', rule: { id: 'b', range, kind: 'dataBar', color: '#00f' } },
    ])
    // Values 2, 3, 5: 3 is one third of the way.
    expect(await book.conditionalFormat('s1', 'r2', 'c1')).toEqual({
      fill: '#555555',
      bar: { length: 1 / 3, color: '#00f' },
    })
  })

  it('evaluates a formula rule through the engine, relative to each cell', async () => {
    const { book, engine } = await setup()
    engine.result = (_sheet, formula) => formula === '={{c1,r2}}>{{$c1,$r1}}'
    await book.apply([
      {
        type: 'addRule',
        sheet: 's1',
        rule: {
          id: 'f',
          range,
          kind: 'formula',
          formula: '={{c1,r1}}>{{$c1,$r1}}',
          style: { bold: true },
        },
      },
    ])
    expect(await book.conditionalFormat('s1', 'r2', 'c1')).toEqual({ style: { bold: true } })
    expect(engine.evaluated.at(-1)).toEqual(['s1', '={{c1,r2}}>{{$c1,$r1}}'])
  })
})

describe('Workbook: data validation', () => {
  const range = { start: { row: 'r4', col: 'c1' }, end: { row: 'r5', col: 'c3' } }

  it('rejects input that is not in a list, and keeps the old value', async () => {
    const { book, s1 } = await setup()
    await book.apply([
      {
        type: 'addValidation',
        sheet: 's1',
        validation: { id: 'l', range, rule: { kind: 'list', values: ['Yes', 'No'] } },
      },
    ])
    expect(await book.setInput('s1', 'r4', 'c1', 'Yes')).toEqual({ ok: true })
    expect(await book.setInput('s1', 'r4', 'c1', 'Maybe')).toEqual({
      ok: false,
      message: 'The value must be one of: Yes, No',
    })
    expect(s1.cell('r4', 'c1')?.value).toBe('Yes')
  })

  it('checks a number range and a formula rule', async () => {
    const { book, engine } = await setup()
    engine.result = (_sheet, formula) => formula !== '=MOD(7,2)=0'
    await book.apply([
      {
        type: 'addValidation',
        sheet: 's1',
        validation: {
          id: 'n',
          range,
          rule: { kind: 'range', min: 0, max: 10 },
          message: '0 to 10',
        },
      },
      {
        type: 'addValidation',
        sheet: 's1',
        validation: { id: 'f', range, rule: { kind: 'formula', formula: '=MOD({{c1,r4}},2)=0' } },
      },
    ])
    expect(await book.validate('s1', 'r4', 'c1', 11)).toEqual({ ok: false, message: '0 to 10' })
    expect(await book.validate('s1', 'r4', 'c1', 7)).toEqual({
      ok: false,
      message: 'The value is not valid',
    })
    engine.result = () => true
    expect(await book.validate('s1', 'r4', 'c1', 8)).toEqual({ ok: true })
  })

  it('gives the default messages in the locale text, with numbers in the locale', async () => {
    const { book } = await setup()
    await book.apply([
      {
        type: 'addValidation',
        sheet: 's1',
        validation: { id: 'n', range, rule: { kind: 'range', min: 0, max: 10000 } },
      },
    ])
    const l = latticeLocale(
      undefined,
      { 'sheet.validation.range': 'Eine Zahl von {min} bis {max}' },
      'de-DE',
    )
    expect(await book.validate('s1', 'r4', 'c1', 20000, l)).toEqual({
      ok: false,
      message: 'Eine Zahl von 0 bis 10.000',
    })
    expect(await book.setInput('s1', 'r4', 'c1', '20000', l)).toEqual({
      ok: false,
      message: 'Eine Zahl von 0 bis 10.000',
    })
    expect(await book.validate('s1', 'r4', 'c1', 20000)).toEqual({
      ok: false,
      message: 'The value must be a number from 0 to 10,000',
    })
  })
})

describe('Workbook: find and replace', () => {
  it('finds cells by the shown text and by the A1 formula text', async () => {
    const { book } = await setup()
    await book.setInput('s2', 'q1', 'k1', 'apple pie')
    await book.setInput('s1', 'r5', 'c1', 'Apple')
    expect(book.find('apple')).toEqual([
      { sheet: 's1', row: 'r5', col: 'c1' },
      { sheet: 's2', row: 'q1', col: 'k1' },
    ])
    expect(book.find('apple', { matchCase: true })).toEqual([{ sheet: 's2', row: 'q1', col: 'k1' }])
    expect(book.find('A1:A2', { formulas: true })).toEqual([{ sheet: 's1', row: 'r3', col: 'c1' }])
  })

  it('replaces in values and in the A1 text of formulas, never in the stored IDs', async () => {
    const { book, s1 } = await setup()
    await book.setInput('s1', 'r5', 'c1', 'old name')
    expect(await book.replace('old', 'new')).toBe(1)
    expect(s1.cell('r5', 'c1')?.value).toBe('new name')
    expect(await book.replace('SUM(A1', 'MAX(A2', { formulas: true })).toBe(1)
    expect(s1.cell('r3', 'c1')?.formula).toBe('=MAX({{c1,r2:c1,r2}})')
  })
})
