// Each kind of op on one session: the ops that do not fit the model, and the undo of each op.
import { describe, expect, it } from 'vitest'
import type { CollabDoc, CollabOp } from '../src/index.ts'
import type { toDoc } from '../src/index.ts'
import { createNet, stateOf } from './harness.ts'

const at = (row: string, col: string) => ({ sheet: 's1', row, col })
const range = (r0: string, c0: string, r1 = r0, c1 = c0) => ({
  sheet: 's1',
  start: { row: r0, col: c0 },
  end: { row: r1, col: c1 },
})

const doc = (): CollabDoc => ({
  sheets: [
    {
      id: 's1',
      name: 'One',
      rows: ['r1', 'r2', 'r3'],
      cols: ['c1', 'c2'],
      cells: [
        { row: 'r1', col: 'c1', value: 2, format: '0.0', style: 'head' },
        { row: 'r2', col: 'c1', formula: '={{c1,r1}}*2', note: 'Twice' },
      ],
      merges: [{ start: { row: 'r2', col: 'c1' }, end: { row: 'r3', col: 'c1' } }],
      colSizes: { c1: 90 },
    },
    { id: 's2', name: 'Two', rows: ['q1'], cols: ['k1'], cells: [] },
  ],
  names: [{ name: 'Rate', ref: '{{s1!$c1,$r1}}' }],
  styles: { head: { bold: true } },
})

async function setup() {
  const net = await createNet(doc())
  const a = await net.client('a')
  const b = await net.client('b')
  await net.flush()
  return { net, a, b }
}

describe('an op that does not fit the model', () => {
  const bad: Record<string, CollabOp> = {
    'a cell in a row that is not there': { type: 'setCell', ...at('x', 'c1'), value: 1 },
    'a cell in a column that is not there': { type: 'setCell', ...at('r1', 'x'), value: 1 },
    'a cell on a sheet that is not there': { type: 'setCell', ...at('r1', 'c1'), sheet: 'x' },
    'a note on a row that is not there': { type: 'setNote', ...at('x', 'c1'), note: 'n' },
    'panes on a sheet that is not there': { type: 'freeze', sheet: 'x', rows: 1, cols: 0 },
    'sizes of columns that are not there': { type: 'resizeCols', sheet: 's1', sizes: { x: 5 } },
    'sizes on a sheet that is not there': { type: 'resizeRows', sheet: 'x', sizes: { r1: 50 } },
    'rows with an ID in use': { type: 'insertRows', sheet: 's1', ids: ['n', 'r1'], before: null },
    'rows before a row that is not there': {
      type: 'insertRows',
      sheet: 's1',
      ids: ['n'],
      before: 'x',
    },
    'columns on a sheet that is not there': {
      type: 'insertCols',
      sheet: 'x',
      ids: ['n'],
      before: null,
    },
    'a delete of rows that are not there': { type: 'deleteRows', sheet: 's1', ids: ['x'] },
    'a delete on a sheet that is not there': { type: 'deleteCols', sheet: 'x', ids: ['c1'] },
    'a range with a row that is not there': { type: 'merge', range: range('r1', 'c1', 'x', 'c2') },
    'a format on a sheet that is not there': {
      type: 'setFormat',
      range: { ...range('r1', 'c1'), sheet: 'x' },
      format: '0',
    },
    'a new sheet with an ID in use': {
      type: 'addSheet',
      id: 's2',
      name: 'New',
      rows: ['r'],
      cols: ['c'],
    },
    'a new sheet with a name in use': {
      type: 'addSheet',
      id: 's3',
      name: 'tWO',
      rows: ['r'],
      cols: ['c'],
    },
    'a delete of a sheet that is not there': { type: 'removeSheet', id: 'x' },
    'a new name that a different sheet has': { type: 'renameSheet', id: 's1', name: 'two' },
    'a new name for a sheet that is not there': { type: 'renameSheet', id: 'x', name: 'New' },
  }
  for (const [name, op] of Object.entries(bad)) {
    it(`does not send ${name}`, async () => {
      const { a } = await setup()
      const before = stateOf(a.book)
      await a.session.apply([op])
      expect(a.session.pending).toBe(0)
      expect(a.session.canUndo).toBe(false)
      expect(stateOf(a.book)).toEqual(before)
    })
  }

  it('does not send a delete of the last sheet', async () => {
    const { a } = await setup()
    await a.session.apply([{ type: 'removeSheet', id: 's2' }])
    await a.session.apply([{ type: 'removeSheet', id: 's1' }])
    expect(a.session.pending).toBe(1)
    expect(a.book.sheets.map(s => s.id)).toEqual(['s1'])
  })

  it('sends only the part of a delete or a resize that fits, one time for each ID', async () => {
    const { a } = await setup()
    a.up.length = 0
    await a.session.apply([
      { type: 'resizeRows', sheet: 's1', sizes: { r1: 40.4, x: 20, r2: null } },
      { type: 'deleteRows', sheet: 's1', ids: ['r3', 'x', 'r3'] },
      { type: 'deleteCols', sheet: 's1', ids: ['c2'] },
      { type: 'renameSheet', id: 's1', name: 'ONE' },
    ])
    expect(a.up).toMatchObject([
      {
        type: 'submit',
        ops: [
          { type: 'resizeRows', sizes: { r1: 40, r2: null } },
          { type: 'deleteRows', ids: ['r3'] },
          { type: 'deleteCols', ids: ['c2'] },
          { type: 'renameSheet', name: 'ONE' },
        ],
      },
    ])
    expect(Object.keys((a.up[0] as { ops: { sizes: object }[] }).ops[0]!.sizes)).toEqual([
      'r1',
      'r2',
    ])
  })
})

describe('the undo of each op', () => {
  const ops: Record<string, CollabOp> = {
    'a value over a value': { type: 'setCell', ...at('r1', 'c1'), value: 5 },
    'a value over a formula': { type: 'setCell', ...at('r2', 'c1'), value: 5 },
    'a value in an empty cell': { type: 'setCell', ...at('r1', 'c2'), value: 5 },
    'a note over a note': { type: 'setNote', ...at('r2', 'c1'), note: 'New' },
    'a note in an empty cell': { type: 'setNote', ...at('r3', 'c2'), note: 'New' },
    panes: { type: 'freeze', sheet: 's1', rows: 1, cols: 1 },
    'column sizes': { type: 'resizeCols', sheet: 's1', sizes: { c1: 100, c2: 80 } },
    'row sizes': { type: 'resizeRows', sheet: 's1', sizes: { r1: 50 } },
    'new rows': { type: 'insertRows', sheet: 's1', ids: ['n1', 'n2'], before: 'r2' },
    'new columns': { type: 'insertCols', sheet: 's1', ids: ['n1'], before: null },
    'a merge': { type: 'merge', range: range('r1', 'c1', 'r1', 'c2') },
    'a merge that is there': { type: 'merge', range: range('r2', 'c1', 'r3', 'c1') },
    'an unmerge': { type: 'unmerge', range: range('r2', 'c1', 'r3', 'c1') },
    'a format': { type: 'setFormat', range: range('r1', 'c1', 'r2', 'c2'), format: '#' },
    'a style': { type: 'setStyle', range: range('r1', 'c1', 'r2', 'c2'), style: { italic: true } },
    'a new name': { type: 'setName', name: 'Tax', ref: '{{s1!$c1,$r2}}' },
    'a new ref of a name': { type: 'setName', name: 'Rate', ref: '{{s1!$c1,$r2}}' },
    'a name that each object has': { type: 'setName', name: 'valueOf', ref: '{{s1!$c1,$r2}}' },
    'a new sheet': { type: 'addSheet', id: 's3', name: 'Three', rows: ['r'], cols: ['c'] },
    'a new name of a sheet': { type: 'renameSheet', id: 's2', name: 'Second' },
  }
  /** The doc with the formats, the styles by value and the names. */
  const fullState = (book: Parameters<typeof toDoc>[0]) => ({
    sheets: stateOf(book),
    names: { ...book.names },
    looks: book.sheets.map(s =>
      [...s.entries()]
        .filter(([, , c]) => c.format || c.style)
        .map(([row, col, c]) => [row, col, c.format, book.styles.get(c.style ?? '')]),
    ),
  })
  for (const [name, op] of Object.entries(ops)) {
    it(`gives the doc of before ${name}, for each user`, async () => {
      const { net, a, b } = await setup()
      const before = fullState(a.book)
      await a.session.apply([op])
      await net.flush()
      if (name !== 'a merge that is there') expect(fullState(b.book)).not.toEqual(before)
      await a.session.undo()
      await net.flush()
      expect(fullState(a.book)).toEqual(before)
      expect(fullState(b.book)).toEqual(before)
    })
  }

  it('a delete has no undo', async () => {
    const { net, a } = await setup()
    await a.session.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r3'] }])
    await a.session.apply([{ type: 'deleteCols', sheet: 's1', ids: ['c2'] }])
    await a.session.apply([{ type: 'removeSheet', id: 's2' }])
    await net.flush()
    expect(a.session.canUndo).toBe(false)
    expect(await a.session.undo()).toEqual([])
  })

  it('goes on to the change before it when the last change has no effect', async () => {
    const { net, a, b } = await setup()
    await a.session.apply([{ type: 'setCell', ...at('r1', 'c2'), value: 1 }])
    await a.session.apply([{ type: 'setNote', ...at('r3', 'c2'), note: 'Gone' }])
    await net.flush()
    await b.session.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r3'] }])
    await net.flush()
    expect(await a.session.undo()).toEqual([{ type: 'setCell', ...at('r1', 'c2') }])
    expect(a.session.canUndo).toBe(false)
  })
})

describe('messages of the server', () => {
  it('ignores a message of a different doc, and reports a gap and a reject with no op', async () => {
    const { a } = await setup()
    const errors: string[] = []
    a.session.onError = error => errors.push(String(error))
    const ops = {
      v: 1 as const,
      type: 'ops' as const,
      clientId: 'b',
      opId: 'b.1',
      ops: [],
      changes: [],
    }
    a.session.receive({ ...ops, docId: 'other', seq: 9 })
    a.session.receive({ ...ops, docId: 'd1', seq: 0 })
    expect(errors).toEqual([])
    a.session.receive({ ...ops, docId: 'd1', seq: 5 })
    a.session.receive({ v: 1, type: 'reject', docId: '', opId: null, reason: 'bad message' })
    expect(errors).toEqual([
      'Error: Lattice: collab seq 5 after 0',
      'Error: Lattice: the collab server rejected a message: bad message',
    ])
    expect(a.session.seq).toBe(0)
  })

  it('takes a reject and an ack only for the op at the head of the queue', async () => {
    const { net, a } = await setup()
    const dropped: string[] = []
    a.session.onDrop = (_ops, reason) => dropped.push(reason)
    a.session.onError = () => {}
    net.disconnect(a)
    await a.session.apply([{ type: 'setCell', ...at('r1', 'c2'), value: 1 }])
    await a.session.apply([{ type: 'setCell', ...at('r2', 'c2'), value: 2 }])
    // The harness queue is on again, but the messages do not reach the server.
    a.online = true
    a.session.open()
    const ids = a.up.map(m => (m as { opId?: string }).opId).filter(id => id !== undefined)
    expect(ids).toHaveLength(2)
    const base = { v: 1, docId: 'd1' } as const
    a.session.receive({ ...base, type: 'reject', opId: ids[1]!, reason: 'no' })
    a.session.receive({ ...base, type: 'ack', opId: ids[1]!, seq: 0 })
    a.session.receive({ ...base, type: 'ack', opId: ids[0]!, seq: 7 })
    expect([a.session.pending, dropped]).toEqual([2, []])
    a.session.receive({ ...base, type: 'reject', opId: ids[0]!, reason: 'limit' })
    expect([a.session.pending, dropped]).toEqual([1, ['limit']])
    expect(a.book.sheet('s1').cell('r1', 'c2')?.value).toBeUndefined()
    a.session.receive({ ...base, type: 'ack', opId: ids[1]!, seq: 0 })
    expect(a.session.pending).toBe(0)
    a.session.close()
  })

  it('throws for an op before the first snapshot', async () => {
    const net = await createNet(doc())
    const a = await net.client('a')
    await expect(a.session.apply([])).rejects.toThrow('wait for `session.ready`')
    expect(a.session.seq).toBeNull()
  })
})
