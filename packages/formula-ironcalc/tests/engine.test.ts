import { describe, expect, it } from 'vitest'
import type { SheetDoc } from '@ember-lattice/formula'
import { newEngine } from './load.ts'

const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`)

const doc = (): SheetDoc => ({
  sheets: [
    {
      id: 's1',
      name: 'Sheet1',
      rows: ids('r', 5),
      cols: ids('c', 3),
      cells: [
        { row: 'r1', col: 'c1', value: 2 },
        { row: 'r2', col: 'c1', value: 3 },
        { row: 'r1', col: 'c2', formula: '={{c1,r1}}*10' },
        { row: 'r3', col: 'c1', formula: '=SUM({{c1,r1:c1,r2}})' },
      ],
    },
    {
      id: 's2',
      name: 'Other',
      rows: ids('q', 2),
      cols: ids('k', 2),
      cells: [{ row: 'q1', col: 'k1', formula: '={{s1!$c1,$r3}}+1' }],
    },
  ],
  names: [{ name: 'Rate', ref: '{{s1!$c1,$r2}}' }],
})

describe('IronCalcEngine', () => {
  it('evaluates formulas that use stored ID refs', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    expect(await engine.evaluate('s1', '={{c2,r1}}+{{c1,r3}}')).toBe(25)
    expect(await engine.evaluate('s1', '={{s2!k1,q1}}*Rate')).toBe(18)
    expect(await engine.evaluate('s1', '=1/0')).toEqual({ error: '#DIV/0!' })
    expect(await engine.evaluate('s1', '="a"&TRUE')).toBe('aTRUE')
  })

  it('gives the changed computed values after a set cell op', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    const changes = await engine.apply([
      { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 4 },
    ])
    expect(changes).toEqual(
      expect.arrayContaining([
        { sheet: 's1', row: 'r1', col: 'c1', value: 4 },
        { sheet: 's1', row: 'r1', col: 'c2', value: 40 },
        { sheet: 's1', row: 'r3', col: 'c1', value: 7 },
        { sheet: 's2', row: 'q1', col: 'k1', value: 8 },
      ]),
    )
    expect(changes).toHaveLength(4)
  })

  it('keeps refs on their cells when rows are inserted and deleted', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    await engine.apply([{ type: 'insertRows', sheet: 's1', ids: ['n1', 'n2'], before: 'r1' }])
    await engine.apply([{ type: 'setCell', sheet: 's1', row: 'n1', col: 'c1', value: 100 }])
    expect(await engine.evaluate('s1', '={{c1,r3}}')).toBe(5)
    const changes = await engine.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r2'] }])
    expect(changes).toEqual(
      expect.arrayContaining([{ sheet: 's1', row: 'r3', col: 'c1', value: 2 }]),
    )
  })

  it('gives the fresh-load error when a delete removes all the rows of a range', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    const changes = await engine.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r1', 'r2'] }])
    const fresh = await newEngine()
    await fresh.load({
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rows: ['r3', 'r4', 'r5'],
          cols: ids('c', 3),
          cells: [{ row: 'r3', col: 'c1', formula: '=SUM({{c1,r1:c1,r2}})' }],
        },
      ],
    })
    const [expected] = await fresh.watch!(null)
    expect(expected?.value).toEqual({ error: '#REF!' })
    expect(changes).toEqual(expect.arrayContaining([expected]))
  })

  it('stores a text value as text, also when it looks like a number or a formula', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    const changes = await engine.apply([
      { type: 'setCell', sheet: 's1', row: 'r4', col: 'c1', value: '=1+1' },
      { type: 'setCell', sheet: 's1', row: 'r5', col: 'c1', value: '12' },
    ])
    expect(changes).toEqual([
      { sheet: 's1', row: 'r4', col: 'c1', value: '=1+1' },
      { sheet: 's1', row: 'r5', col: 'c1', value: '12' },
    ])
  })

  it('reads numbers back with 15 significant digits and dates as serials', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    expect(await engine.evaluate('s1', '=1/3')).toBeCloseTo(1 / 3, 14)
    expect(await engine.evaluate('s1', '=DATE(2026,1,2)')).toBe(46024)
    expect(await engine.evaluate('s1', '=1E+300')).toBe(1e300)
    expect(await engine.evaluate('s1', '=-1E-100')).toBe(-1e-100)
  })

  it('diffs only the watched range when a viewport is set', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    const current = await engine.watch([{ sheet: 's1', rows: ['r1'], cols: ['c1', 'c2'] }])
    expect(current).toEqual([
      { sheet: 's1', row: 'r1', col: 'c1', value: 2 },
      { sheet: 's1', row: 'r1', col: 'c2', value: 20 },
    ])
    const changes = await engine.apply([
      { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 5 },
    ])
    expect(changes).toEqual([
      { sheet: 's1', row: 'r1', col: 'c1', value: 5 },
      { sheet: 's1', row: 'r1', col: 'c2', value: 50 },
    ])
  })

  it('adds, renames and removes sheets and names', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    await engine.apply([
      { type: 'addSheet', id: 's3', name: 'Third', rows: ['t1'], cols: ['u1'] },
      { type: 'setCell', sheet: 's3', row: 't1', col: 'u1', formula: '={{s1!c1,r1}}+Rate' },
      { type: 'renameSheet', id: 's1', name: 'Main' },
      { type: 'setName', name: 'Rate', ref: '{{s1!$c1,$r1}}' },
    ])
    expect(await engine.evaluate('s3', '={{u1,t1}}')).toBe(4)
    await engine.apply([{ type: 'removeSheet', id: 's2' }])
    expect(await engine.evaluate('s3', '={{u1,t1}}')).toBe(4)
  })

  it('takes a batch that sets a cell and then deletes its row or its sheet', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    await engine.apply([
      { type: 'setCell', sheet: 's1', row: 'r5', col: 'c1', value: 1 },
      { type: 'deleteRows', sheet: 's1', ids: ['r5'] },
      { type: 'setCell', sheet: 's2', row: 'q2', col: 'k2', value: 1 },
      { type: 'removeSheet', id: 's2' },
    ])
    expect(await engine.evaluate('s1', '={{c1,r3}}')).toBe(5)
  })

  it('forgets the range formulas of a deleted row, column or sheet', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    // The SUM is in r3 and c1.
    await engine.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r3'] }])
    await engine.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r1'] }])
    expect(await engine.evaluate('s1', '={{c1,r2}}')).toBe(3)

    await engine.load(doc())
    await engine.apply([{ type: 'deleteCols', sheet: 's1', ids: ['c1'] }])
    await engine.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r1'] }])

    await engine.load(doc())
    await engine.apply([
      { type: 'setCell', sheet: 's2', row: 'q2', col: 'k2', formula: '=SUM({{s1!c1,r1:c1,r2}})' },
      { type: 'removeSheet', id: 's2' },
      { type: 'deleteRows', sheet: 's1', ids: ['r1'] },
    ])
    expect(await engine.evaluate('s1', '={{c1,r3}}')).toBe(3)
  })

  it('moves the end of a range when a row and a column have the same ID', async () => {
    const engine = await newEngine()
    await engine.load({
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rows: ['1', '2', '3', '4'],
          cols: ['1', '2', '3'],
          cells: [
            { row: '1', col: '1', value: 1 },
            { row: '2', col: '1', value: 2 },
            { row: '3', col: '1', value: 4 },
            { row: '4', col: '3', formula: '=SUM({{1,1:1,3}})' },
          ],
        },
      ],
    })
    // Row 3 is the end of the range, and the formula is in column 3.
    expect(await engine.apply([{ type: 'deleteRows', sheet: 's1', ids: ['3'] }])).toEqual([
      { sheet: 's1', row: '4', col: '3', value: 3 },
    ])
  })

  it('gives #NUM! for a number that a cell cannot hold', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    const set = (row: string, value: number) =>
      ({ type: 'setCell', sheet: 's1', row, col: 'c3', value }) as const
    expect(await engine.apply([set('r1', NaN), set('r2', Infinity)])).toEqual([
      { sheet: 's1', row: 'r1', col: 'c3', value: { error: '#NUM!' } },
      { sheet: 's1', row: 'r2', col: 'c3', value: { error: '#NUM!' } },
    ])
  })

  it('inserts and deletes columns, and moves the end of a range', async () => {
    const engine = await newEngine()
    await engine.load({
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          rows: ['r1', 'r2'],
          cols: ids('c', 4),
          cells: [
            { row: 'r1', col: 'c1', value: 1 },
            { row: 'r1', col: 'c2', value: 2 },
            { row: 'r1', col: 'c3', value: 4 },
            { row: 'r2', col: 'c1', formula: '=SUM({{c1,r1:c3,r1}})' },
          ],
        },
      ],
    })
    await engine.apply([
      { type: 'insertCols', sheet: 's1', ids: ['n1'], before: 'c2' },
      { type: 'insertCols', sheet: 's1', ids: ['n2'], before: null },
      { type: 'setCell', sheet: 's1', row: 'r1', col: 'n1', value: 8 },
      { type: 'setCell', sheet: 's1', row: 'r1', col: 'n2', value: 16 },
    ])
    expect(await engine.evaluate('s1', '={{c1,r2}}')).toBe(15)
    const changes = await engine.apply([
      { type: 'deleteCols', sheet: 's1', ids: ['c3', 'c2', 'nope'] },
    ])
    expect(changes).toEqual([{ sheet: 's1', row: 'r2', col: 'c1', value: 9 }])
    await expect(
      engine.apply([{ type: 'insertRows', sheet: 's1', ids: ['x'], before: 'nope' }]),
    ).rejects.toThrow('Lattice: no row or column "nope"')
    await expect(
      engine.apply([{ type: 'setCell', sheet: 's1', row: 'nope', col: 'c1' }]),
    ).rejects.toThrow('Lattice: no cell at row "nope", column "c1" on sheet "s1"')
  })

  it('makes, changes and deletes a name in any case, and clears a cell', async () => {
    const engine = await newEngine()
    await engine.load(doc())
    await engine.apply([{ type: 'setName', name: 'Tax', ref: '{{s1!$c1,$r1}}' }])
    expect(await engine.evaluate('s1', '=Tax')).toBe(2)
    await engine.apply([{ type: 'setName', name: 'TAX', ref: '{{s1!$c1,$r2}}' }])
    expect(await engine.evaluate('s1', '=Tax')).toBe(3)
    await engine.apply([
      { type: 'setName', name: 'tax', ref: null },
      { type: 'setName', name: 'NotThere', ref: null },
      { type: 'setFormat', sheet: 's1', cells: [], format: '0' } as never,
    ])
    expect(await engine.evaluate('s1', '=Tax')).toEqual({ error: '#NAME?' })
    const cleared = { type: 'setCell', sheet: 's1', row: 'r2', col: 'c1' } as const
    expect(await engine.apply([cleared])).toEqual(
      expect.arrayContaining([{ sheet: 's1', row: 'r2', col: 'c1', value: null }]),
    )
    expect(await engine.apply([cleared])).toEqual([])
  })

  it('loads a doc with a name whose row or sheet is gone', async () => {
    const engine = await newEngine()
    await engine.load({
      sheets: [
        {
          id: 's1',
          name: 'Main',
          rows: ['r1'],
          cols: ['c1', 'c2'],
          cells: [
            { row: 'r1', col: 'c1', value: 4 },
            { row: 'r1', col: 'c2', formula: '=Kept*2' },
          ],
        },
      ],
      names: [
        { name: 'Rate', ref: '{{s1!$c1,$gone}}' },
        { name: 'Total', ref: '{{gone!$c1,$r1}}' },
        { name: 'Kept', ref: '{{s1!$c1,$r1}}' },
      ],
    })
    expect(await engine.evaluate('s1', '=Kept')).toBe(4)
    expect(await engine.evaluate('s1', '=Rate')).toEqual({ error: '#NAME?' })
    await engine.apply([
      { type: 'setName', name: 'Rate', ref: null },
      { type: 'setName', name: 'Total', ref: '{{s1!$c1,$r1}}' },
    ])
    expect(await engine.evaluate('s1', '=Total')).toBe(4)
  })

  it.each([
    ['a space before a ref that is gone', ' {{s1!$c1,$gone}}'],
    ['a space after a ref that is gone', '{{s1!$c1,$gone}}\u00a0'],
    ['a formula sign', '={{s1!$c1,$r1}}'],
    ['a formula', '{{s1!$c1,$r1}}*2'],
    ['no ref', ''],
  ])('loads a doc with a name that IronCalc refuses: %s', async (_, ref) => {
    const engine = await newEngine()
    const cells = [{ row: 'r1', col: 'c1', value: 4 }]
    await engine.load({
      sheets: [{ id: 's1', name: 'Main', rows: ['r1'], cols: ['c1'], cells }],
      names: [
        { name: 'Refused', ref },
        { name: 'Kept', ref: ' {{s1!$c1,$r1}}' },
      ],
    })
    expect(await engine.evaluate('s1', '=Kept')).toBe(4)
    expect(await engine.evaluate('s1', '=Refused')).toEqual({ error: '#NAME?' })
    await engine.apply([{ type: 'setName', name: 'Refused', ref: null }])
    await engine.apply([{ type: 'setName', name: 'Refused', ref: '{{s1!$c1,$r1}}' }])
    expect(await engine.evaluate('s1', '=Refused')).toBe(4)
  })

  it('asks for load() first, and after dispose()', async () => {
    const engine = await newEngine()
    await expect(engine.apply([])).rejects.toThrow('Lattice: call load()')
    await engine.load(doc())
    engine.dispose()
    engine.dispose()
    await expect(engine.watch(null)).rejects.toThrow('Lattice: call load()')
  })

  it('lists its functions', async () => {
    const engine = await newEngine()
    expect(engine.functions().map(f => f.name)).toEqual(
      expect.arrayContaining(['SUM', 'XLOOKUP', 'LET']),
    )
  })

  it('gives a signature for each function, for the formula bar help', async () => {
    const engine = await newEngine()
    const list = engine.functions()
    for (const f of list) {
      expect(f.signature, f.name).toMatch(new RegExp(`^${f.name.replace('.', '\\.')}\\(.*\\)$`))
    }
    expect(list.find(f => f.name === 'SUM')?.signature).toBe('SUM(number1, [number2], ...)')
    expect(list.find(f => f.name === 'PI')?.signature).toBe('PI()')
  })
})
