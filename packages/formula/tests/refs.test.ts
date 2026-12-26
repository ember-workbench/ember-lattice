import { describe, expect, it } from 'vitest'
import { createRefContext, shrinkDeleted, storedRefs, toA1, toStored } from '../src/index.ts'

const doc = () => ({
  sheets: [
    { id: 's1', name: 'Sheet1', rows: ['r1', 'r2', 'r3', 'r4'], cols: ['c1', 'c2', 'c3'] },
    { id: 's2', name: 'My Sheet', rows: ['q1', 'q2'], cols: ['k1', 'k2'] },
  ],
})

describe('toStored and toA1', () => {
  it('stores refs by row and column ID, with $ flags and the sheet ID', () => {
    const ctx = createRefContext(doc())
    expect(toStored('=A1+$B$2', 's1', ctx)).toBe('={{c1,r1}}+{{$c2,$r2}}')
    expect(toStored("=SUM('My Sheet'!A1:B2)", 's1', ctx)).toBe('=SUM({{s2!k1,q1:k2,q2}})')
    expect(toStored('=SUM(B:C)+SUM($2:3)', 's1', ctx)).toBe('=SUM({{c2,:c3,}})+SUM({{,$r2:,r3}})')
  })

  it('leaves strings, names and functions as they are', () => {
    const ctx = createRefContext(doc())
    expect(toStored('=LOG10(A1)&"A1"&Tax', 's1', ctx)).toBe('=LOG10({{c1,r1}})&"A1"&Tax')
  })

  it('prints the stored form back to the same A1 text', () => {
    const ctx = createRefContext(doc())
    for (const formula of ['=A1+$B$2', "=SUM('My Sheet'!A1:B2)", '=SUM(B:C)+SUM($2:3)']) {
      expect(toA1(toStored(formula, 's1', ctx), 's1', ctx)).toBe(formula)
    }
  })

  it('keeps a ref on its cell when a row is inserted above it', () => {
    const d = doc()
    const stored = toStored('=B2*2', 's1', createRefContext(d))
    d.sheets[0]!.rows.splice(0, 0, 'new')
    expect(toA1(stored, 's1', createRefContext(d))).toBe('=B3*2')
  })

  it('keeps a cross-sheet ref valid when the sheet gets a new name', () => {
    const d = doc()
    const stored = toStored("='My Sheet'!A1", 's1', createRefContext(d))
    d.sheets[1]!.name = 'Data'
    expect(toA1(stored, 's1', createRefContext(d))).toBe('=Data!A1')
  })

  it('prints #REF! for a ref to a deleted row', () => {
    const d = doc()
    const stored = toStored('=B2+1', 's1', createRefContext(d))
    d.sheets[0]!.rows.splice(1, 1)
    expect(toA1(stored, 's1', createRefContext(d))).toBe('=#REF!+1')
  })

  it('gives #REF! for a ref outside the sheet', () => {
    expect(toStored('=Z99', 's1', createRefContext(doc()))).toBe('=#REF!')
  })

  it('gives #REF! for a sheet that is not there, and for an end outside the sheet', () => {
    const ctx = createRefContext(doc())
    expect(toStored('=Nope!A1+A1:Z9+A1:A9+A:Z+1:9', 's1', ctx)).toBe(
      '=#REF!+#REF!+#REF!+#REF!+#REF!',
    )
    expect(toStored('=A1', 'nope', ctx)).toBe('=#REF!')
    expect(toStored('=SHEET1!A1', 's2', ctx)).toBe('={{s1!c1,r1}}')
    expect(toA1('={{s9!c1,r1}}+{{c1,r1:c9,r1}}+{{c1,r1:c1,r9}}', 's1', ctx)).toBe(
      '=#REF!+#REF!+#REF!',
    )
  })

  it('stores a ref to a sheet name with letters that are not ASCII', () => {
    const d = doc()
    d.sheets[1]!.name = 'Umsätze'
    const ctx = createRefContext(d)
    expect(toStored('=Umsätze!A1*2', 's1', ctx)).toBe('={{s2!k1,q1}}*2')
  })

  it('reads a stored ref after a letter that is not ASCII, as an older version wrote it', () => {
    const ctx = createRefContext(doc())
    expect(toA1('=Straß{{c1,r1}}', 's1', ctx)).toBe('=StraßA1')
    expect(storedRefs('=売上{{c1,r1}}+Tax{{c2,r2}}')).toHaveLength(1)
    expect(shrinkDeleted('=ä{{c1,r1:c1,r3}}', 's1', ctx, { sheet: 's1', rows: ['r3'] })).toBe(
      '=ä{{c1,r1:c1,r2}}',
    )
  })

  it('lists the refs in a stored formula', () => {
    const ctx = createRefContext(doc())
    expect(storedRefs(toStored('=A1+My_Name+Sheet1!B2:C3', 's1', ctx))).toEqual([
      { start: { col: 'c1', row: 'r1', colAbs: false, rowAbs: false } },
      {
        sheet: 's1',
        start: { col: 'c2', row: 'r2', colAbs: false, rowAbs: false },
        end: { col: 'c3', row: 'r3', colAbs: false, rowAbs: false },
      },
    ])
  })
})

describe('shrinkDeleted', () => {
  it('moves the ends of a range that goes from the bottom to the top', () => {
    const d = doc()
    const ctx = createRefContext(d)
    const stored = toStored('=SUM(C4:A1)', 's1', ctx)
    const rows = shrinkDeleted(stored, 's1', ctx, { sheet: 's1', rows: ['r4', 'r1'] })
    expect(rows).toBe('=SUM({{c3,r3:c1,r2}})')
    expect(shrinkDeleted(stored, 's1', ctx, { sheet: 's1', cols: ['c3'] })).toBe(
      '=SUM({{c2,r4:c1,r1}})',
    )
  })

  it('moves whole columns, and leaves whole rows, single cells and other sheets', () => {
    const ctx = createRefContext(doc())
    const stored = toStored("=SUM(A:C)+SUM(1:2)+C1+SUM('My Sheet'!A1:B2)", 's1', ctx)
    expect(shrinkDeleted(stored, 's1', ctx, { sheet: 's1', cols: ['c3'] })).toBe(
      '=SUM({{c1,:c2,}})+SUM({{,r1:,r2}})+{{c3,r1}}+SUM({{s2!k1,q1:k2,q2}})',
    )
    expect(shrinkDeleted(stored, 's1', ctx, { sheet: 's2', rows: ['q1'] })).toBe(
      '=SUM({{c1,:c3,}})+SUM({{,r1:,r2}})+{{c3,r1}}+SUM({{s2!k1,q2:k2,q2}})',
    )
    expect(shrinkDeleted(stored, 's1', ctx, { sheet: 's1' })).toBe(stored)
    expect(shrinkDeleted(stored, 's1', ctx, { sheet: 's1', rows: [], cols: ['x'] })).toBe(stored)
  })

  it('moves a range end that a delete removes, as Excel does', () => {
    const d = doc()
    const ctx = createRefContext(d)
    const stored = toStored('=SUM(A1:A4)+SUM(A2:A3)+A4', 's1', ctx)
    const shrunk = shrinkDeleted(stored, 's1', ctx, { sheet: 's1', rows: ['r4', 'r2', 'r3'] })
    d.sheets[0]!.rows = ['r1']
    expect(toA1(shrunk, 's1', createRefContext(d))).toBe('=SUM(A1:A1)+SUM(#REF!)+#REF!')
  })
})
