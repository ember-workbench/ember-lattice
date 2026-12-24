import { describe, expect, it } from 'vitest'
import { createDocServer, createMemoryStore } from '../../src/index'
import type { CollabDoc, CollabOp, ServerMessage } from '../../src/index'
import { newEngine } from '../../../formula-ironcalc/tests/load.ts'

const doc = (): CollabDoc => ({
  sheets: [
    {
      id: 's1',
      name: 'Sheet1',
      rows: ['r1', 'r2', 'r3', 'r4'],
      cols: ['c1', 'c2'],
      cells: [
        { row: 'r1', col: 'c1', value: 2 },
        { row: 'r2', col: 'c1', value: 3 },
        { row: 'r4', col: 'c1', formula: '=SUM({{c1,r1:c1,r3}})' },
      ],
    },
  ],
})

async function setup(snapshotEvery = 100) {
  const store = createMemoryStore()
  const server = createDocServer({ store, engine: newEngine, snapshotEvery })
  await server.create('d1', doc())
  const client = async (clientId: string, sinceSeq: number | null = 0) => {
    const inbox: ServerMessage[] = []
    const conn = server.connect(m => inbox.push(m))
    await conn.receive({ v: 1, type: 'join', docId: 'd1', clientId, sinceSeq })
    let n = 0
    const submit = (ops: CollabOp[], baseSeq = 0, opId = `${clientId}-${++n}`) =>
      conn.receive({ v: 1, type: 'submit', docId: 'd1', clientId, opId, baseSeq, ops })
    return { inbox, conn, submit }
  }
  return { store, server, client }
}

const set = (row: string, col: string, value: number): CollabOp => ({
  type: 'setCell',
  sheet: 's1',
  row,
  col,
  value,
})

const cellOf = (d: CollabDoc, row: string, col: string) =>
  d.sheets[0]!.cells.find(c => c.row === row && c.col === col)

describe('createDocServer', () => {
  it('sends a snapshot with computed values on join', async () => {
    const { client } = await setup()
    const a = await client('a', null)
    expect(a.inbox).toHaveLength(1)
    const snap = a.inbox[0]
    expect(snap?.type).toBe('snapshot')
    if (snap?.type === 'snapshot') {
      expect(snap.seq).toBe(0)
      expect(cellOf(snap.doc, 'r4', 'c1')?.computed).toBe(5)
    }
  })

  it('orders submits, recalcs and sends the ops to every client', async () => {
    const { client } = await setup()
    const a = await client('a')
    const b = await client('b')
    await a.submit([set('r3', 'c1', 10)])
    for (const inbox of [a.inbox, b.inbox]) {
      expect(inbox.at(-1)).toMatchObject({
        type: 'ops',
        seq: 1,
        clientId: 'a',
        opId: 'a-1',
        ops: [set('r3', 'c1', 10)],
        changes: expect.arrayContaining([{ sheet: 's1', row: 'r4', col: 'c1', value: 15 }]),
      })
    }
  })

  it('keeps the engine value of a formula cell that a batch first set to a plain value', async () => {
    const { client, server } = await setup()
    const a = await client('a')
    const formula: CollabOp = {
      type: 'setCell',
      sheet: 's1',
      row: 'r3',
      col: 'c2',
      formula: '={{c1,r1}}*2',
    }
    await a.submit([formula])
    await a.submit([set('r3', 'c2', 9), formula], 1)
    expect(cellOf((await server.snapshot('d1')).doc, 'r3', 'c2')?.computed).toBe(4)
    expect(cellOf(await server.docAt('d1', 2), 'r3', 'c2')?.computed).toBe(4)
  })

  it('keeps the last write to one cell in server order', async () => {
    const { client, server } = await setup()
    const a = await client('a')
    const b = await client('b')
    await b.submit([set('r1', 'c2', 1)], 0)
    await a.submit([set('r1', 'c2', 2)], 0)
    const snap = await server.snapshot('d1')
    expect(cellOf(snap.doc, 'r1', 'c2')?.value).toBe(2)
  })

  it('drops an edit to a deleted row and rejects a submit with no op left', async () => {
    const { client, server } = await setup()
    const a = await client('a')
    const b = await client('b')
    await a.submit([{ type: 'deleteRows', sheet: 's1', ids: ['r2'] }])
    await b.submit([set('r2', 'c2', 7), set('r1', 'c2', 8)], 0)
    expect(b.inbox.at(-1)).toMatchObject({ type: 'ops', seq: 2, ops: [set('r1', 'c2', 8)] })
    await b.submit([set('r2', 'c2', 9)], 0)
    expect(b.inbox.at(-1)).toMatchObject({ type: 'reject', opId: 'b-2', reason: 'conflict' })
    expect((await server.snapshot('d1')).seq).toBe(2)
  })

  it('moves a late insert before a deleted row, and late range ends, to live rows', async () => {
    const { client, server } = await setup()
    const a = await client('a')
    const b = await client('b')
    await a.submit([{ type: 'deleteRows', sheet: 's1', ids: ['r2', 'r3'] }])
    await b.submit(
      [
        { type: 'insertRows', sheet: 's1', ids: ['n1'], before: 'r3' },
        { type: 'setCell', sheet: 's1', row: 'r1', col: 'c2', formula: '=SUM({{c1,r1:c1,r3}})' },
        {
          type: 'merge',
          range: { sheet: 's1', start: { row: 'r2', col: 'c1' }, end: { row: 'r4', col: 'c2' } },
        },
      ],
      0,
    )
    expect(b.inbox.at(-1)).toMatchObject({
      type: 'ops',
      ops: [
        { type: 'insertRows', ids: ['n1'], before: 'r4' },
        { type: 'setCell', formula: '=SUM({{c1,r1:c1,r1}})' },
        {
          type: 'merge',
          range: { start: { row: 'n1', col: 'c1' }, end: { row: 'r4', col: 'c2' } },
        },
      ],
    })
    const snap = await server.snapshot('d1')
    expect(snap.doc.sheets[0]!.rows).toEqual(['r1', 'n1', 'r4'])
    expect(snap.doc.sheets[0]!.merges).toHaveLength(1)
  })

  it('sequences column and row sizes as clamped model ops, and keeps them in the snapshot', async () => {
    const { client, server } = await setup()
    const a = await client('a')
    const b = await client('b')
    await a.submit([
      { type: 'resizeCols', sheet: 's1', sizes: { c1: 150.5, c2: 1, gone: 80 } },
      { type: 'resizeRows', sheet: 's1', sizes: { r1: 999 } },
    ])
    // The server gives the ops as it applied them: clamped, rounded, and only live IDs.
    expect(b.inbox.at(-1)).toMatchObject({
      type: 'ops',
      seq: 1,
      ops: [
        { type: 'resizeCols', sheet: 's1', sizes: { c1: 151, c2: 20 } },
        { type: 'resizeRows', sheet: 's1', sizes: { r1: 400 } },
      ],
      changes: [],
    })
    // An op with no live ID drops.
    await a.submit([{ type: 'resizeCols', sheet: 's1', sizes: { gone: 80 } }], 1)
    expect(a.inbox.at(-1)).toMatchObject({ type: 'reject', reason: 'conflict' })
    const snap = await server.snapshot('d1')
    expect(snap.doc.sheets[0]!.colSizes).toEqual({ c1: 151, c2: 20 })
    expect(snap.doc.sheets[0]!.rowSizes).toEqual({ r1: 400 })
    await a.submit(
      [
        { type: 'resizeCols', sheet: 's1', sizes: { c2: null } },
        { type: 'deleteCols', sheet: 's1', ids: ['c1'] },
        { type: 'resizeRows', sheet: 's1', sizes: { r1: null } },
      ],
      1,
    )
    const after = (await server.snapshot('d1')).doc.sheets[0]!
    expect(after.colSizes).toBeUndefined()
    expect(after.rowSizes).toBeUndefined()
    expect((await server.docAt('d1', 1)).sheets[0]!.colSizes).toEqual({ c1: 151, c2: 20 })
  })

  it('sequences notes and frozen panes as ops, and keeps them in the snapshot and the log', async () => {
    const { client, server } = await setup()
    const a = await client('a')
    const b = await client('b')
    const note: CollabOp = { type: 'setNote', sheet: 's1', row: 'r1', col: 'c1', note: 'Check' }
    const freeze: CollabOp = { type: 'freeze', sheet: 's1', rows: 1, cols: 1 }
    await a.submit([note, freeze])
    expect(b.inbox.at(-1)).toMatchObject({ type: 'ops', seq: 1, ops: [note, freeze], changes: [] })
    // A note on an empty cell makes a cell with the note only.
    await a.submit([{ ...note, row: 'r3', col: 'c2', note: 'Empty' }], 1)
    const snap = await server.snapshot('d1')
    expect(snap.doc.sheets[0]!.frozen).toEqual({ rows: 1, cols: 1 })
    expect(cellOf(snap.doc, 'r1', 'c1')).toMatchObject({ value: 2, note: 'Check' })
    expect(cellOf(snap.doc, 'r3', 'c2')).toEqual({ row: 'r3', col: 'c2', note: 'Empty' })
    const rebuilt = await server.docAt('d1', 2)
    expect(rebuilt.sheets[0]!.frozen).toEqual({ rows: 1, cols: 1 })
    expect(cellOf(rebuilt, 'r3', 'c2')).toEqual({ row: 'r3', col: 'c2', note: 'Empty' })
    await a.submit(
      [
        { ...note, note: null },
        { ...freeze, rows: 0, cols: 0 },
      ],
      2,
    )
    const after = (await server.snapshot('d1')).doc
    expect(cellOf(after, 'r1', 'c1')?.note).toBeUndefined()
    expect(after.sheets[0]!.frozen).toBeUndefined()
    // A note on a deleted row drops.
    await a.submit([{ type: 'deleteRows', sheet: 's1', ids: ['r2'] }], 3)
    await b.submit([{ ...note, row: 'r2' }], 3)
    expect(b.inbox.at(-1)).toMatchObject({ type: 'reject', reason: 'conflict' })
  })

  it('runs the messages of one link in order, also when the transport does not wait', async () => {
    const { server } = await setup()
    const inbox: ServerMessage[] = []
    const conn = server.connect(m => inbox.push(m))
    void conn.receive({ v: 1, type: 'join', docId: 'd1', clientId: 'a', sinceSeq: 0 })
    await conn.receive({
      v: 1,
      type: 'submit',
      docId: 'd1',
      clientId: 'a',
      opId: 'a1',
      baseSeq: 0,
      ops: [set('r1', 'c2', 1)],
    })
    expect(inbox.map(m => m.type)).toEqual(['ops'])
  })

  it('keeps the model equal to the log when the engine fails on an op', async () => {
    const { client, server } = await setup()
    const a = await client('a')
    await a.submit([{ type: 'setName', name: 'Bad', ref: '((((' }])
    expect(a.inbox.at(-1)).toMatchObject({ type: 'reject', opId: 'a-1', reason: 'invalid' })
    await a.submit([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c2', formula: '=((((' }])
    expect(a.inbox.at(-1)).toMatchObject({ type: 'ops', seq: 1 })
    await a.submit([set('r3', 'c1', 10)])
    const snap = await server.snapshot('d1')
    expect(snap.doc).toEqual(await server.docAt('d1', snap.seq))
    expect(cellOf(snap.doc, 'r4', 'c1')?.computed).toBe(15)
  })

  it('rejects a bad message, a submit before join and a spoofed client ID', async () => {
    const { server, client } = await setup()
    const inbox: ServerMessage[] = []
    const conn = server.connect(m => inbox.push(m))
    await conn.receive({ v: 1, type: 'nope' })
    await conn.receive({
      v: 1,
      type: 'submit',
      docId: 'd1',
      clientId: 'x',
      opId: 'x1',
      baseSeq: 0,
      ops: [],
    })
    const a = await client('a')
    await a.conn.receive({
      v: 1,
      type: 'submit',
      docId: 'd1',
      clientId: 'b',
      opId: 'b1',
      baseSeq: 0,
      ops: [],
    })
    expect(inbox.map(m => m.type === 'reject' && m.reason)).toEqual(['bad_message', 'not_joined'])
    expect(a.inbox.at(-1)).toMatchObject({ type: 'reject', reason: 'not_joined' })
    const unknown = server.connect(m => inbox.push(m))
    await unknown.receive({ v: 1, type: 'join', docId: 'nope', clientId: 'a', sinceSeq: null })
    expect(inbox.at(-1)).toMatchObject({ type: 'reject', reason: 'unknown_doc' })
  })

  it('applies a resent submit once and acks it again; catch-up sends the missed ops', async () => {
    const { client } = await setup()
    const a = await client('a')
    await a.submit([set('r1', 'c2', 1)], 0, 'a-x')
    await a.submit([set('r1', 'c2', 2)], 0, 'a-y')
    a.conn.close()
    const again = await client('a', 1)
    expect(again.inbox.map(m => m.type === 'ops' && m.seq)).toEqual([2])
    await again.submit([set('r1', 'c2', 2)], 1, 'a-y')
    expect(again.inbox.at(-1)).toEqual({ v: 1, type: 'ack', docId: 'd1', opId: 'a-y', seq: 2 })
  })

  it('takes a snapshot every N ops and rebuilds the doc at any seq from the log', async () => {
    const { client, server, store } = await setup(2)
    const a = await client('a')
    for (let i = 1; i <= 5; i++) await a.submit([set('r1', 'c2', i)], i - 1)
    expect((await store.snapshot('d1'))?.seq).toBe(4)
    expect((await server.history('d1')).map(e => e.seq)).toEqual([1, 2, 3, 4, 5])
    expect(cellOf(await server.docAt('d1', 3), 'r1', 'c2')?.value).toBe(3)
    expect(cellOf(await server.docAt('d1', 0), 'r1', 'c2')).toBeUndefined()
    // A new server on the same store loads the snapshot and the log after it.
    const second = createDocServer({ store, engine: newEngine })
    const snap = await second.snapshot('d1')
    expect(snap.seq).toBe(5)
    expect(cellOf(snap.doc, 'r1', 'c2')?.value).toBe(5)
  })

  it('sends presence to the other clients, and a leave on close', async () => {
    const { client } = await setup()
    const a = await client('a')
    const b = await client('b')
    const cursor = { sheet: 's1', row: 'r1', col: 'c1' }
    await a.conn.receive({
      v: 1,
      type: 'presence',
      docId: 'd1',
      cursor,
      selection: null,
      editing: cursor,
    })
    expect(b.inbox.at(-1)).toMatchObject({
      type: 'presence',
      clientId: 'a',
      cursor,
      editing: cursor,
    })
    expect(a.inbox.some(m => m.type === 'presence')).toBe(false)
    const c = await client('c')
    expect(c.inbox.find(m => m.type === 'presence')).toMatchObject({ clientId: 'a', cursor })
    a.conn.close()
    expect(b.inbox.at(-1)).toEqual({ v: 1, type: 'leave', docId: 'd1', clientId: 'a' })
  })
})
