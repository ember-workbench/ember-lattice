import { describe, expect, it } from 'vitest'
import type { FormulaEngine, SheetOp } from '@ember-lattice/formula'
import type { CollabDoc, CollabOp } from '../../server/src/index.ts'
import { createNet, nullEngine, stateOf } from './harness.ts'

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

const set = (row: string, col: string, value: number): SheetOp => ({
  type: 'setCell',
  sheet: 's1',
  row,
  col,
  value,
})

const cell = (
  link: { book: { sheet(id: string): { cell(r: string, c: string): unknown } } },
  row: string,
  col: string,
) => link.book.sheet('s1').cell(row, col) as { value?: unknown; computed?: unknown } | undefined

async function setup() {
  const net = await createNet(doc())
  const a = await net.client('a', { name: 'Ann' })
  const b = await net.client('b', { name: 'Bob' })
  await net.flush()
  return { net, a, b }
}

describe('CollabSession', () => {
  it('loads the snapshot with the server values', async () => {
    const { a } = await setup()
    await a.session.ready
    expect(a.session.seq).toBe(0)
    expect(cell(a, 'r4', 'c1')?.computed).toBe(5)
  })

  it('applies a local op at once, sends it and takes the server values', async () => {
    const { net, a, b } = await setup()
    void a.session.apply([set('r3', 'c1', 10)])
    expect(cell(a, 'r3', 'c1')?.value).toBe(10)
    expect(a.session.pending).toBe(1)
    await net.flush()
    expect(a.session.pending).toBe(0)
    for (const link of [a, b]) expect(cell(link, 'r4', 'c1')?.computed).toBe(15)
    expect(stateOf(a.book)).toEqual(stateOf((await net.server.snapshot('d1')).doc))
  })

  it('shows the server value when the local engine of the view gives another one', async () => {
    const net = await createNet(doc())
    const wrong: FormulaEngine = {
      ...nullEngine(),
      apply: async () => [{ sheet: 's1', row: 'r4', col: 'c1', value: 999 }],
    }
    const a = await net.client('a', { engine: wrong })
    const b = await net.client('b')
    await net.flush()
    void b.session.apply([set('r3', 'c1', 10)])
    await net.flush()
    void a.session.apply([set('r3', 'c2', 1)])
    await net.flush()
    expect(cell(a, 'r4', 'c1')?.computed).toBe(15)
  })

  it('rebases pending ops: the last write to a cell in server order wins on every client', async () => {
    const { net, a, b } = await setup()
    void a.session.apply([set('r1', 'c2', 1)])
    void b.session.apply([set('r1', 'c2', 2)])
    await net.step(b, 'up')
    await net.step(a, 'up')
    // A gets the op of B while its own op waits: A keeps its own value on screen.
    await net.step(a, 'down')
    expect(cell(a, 'r1', 'c2')?.value).toBe(1)
    await net.flush()
    for (const link of [a, b]) expect(cell(link, 'r1', 'c2')?.value).toBe(1)
  })

  it('drops an edit to a row that another user deleted, and tells the user', async () => {
    const { net, a, b } = await setup()
    const dropped: CollabOp[][] = []
    b.session.onDrop = ops => dropped.push(ops)
    void a.session.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r2'] }])
    void b.session.apply([set('r2', 'c2', 7)])
    await net.flush()
    expect(dropped).toEqual([[set('r2', 'c2', 7)]])
    for (const link of [a, b]) expect(link.book.sheet('s1').rows).toEqual(['r1', 'r3', 'r4'])
    expect(stateOf(b.book)).toEqual(stateOf(a.book))
  })

  it('sends each op of a resize drag, and undoes the whole drag in one step', async () => {
    const { net, a, b } = await setup()
    const dropped: CollabOp[][] = []
    a.session.onDrop = ops => dropped.push(ops)
    await a.session.apply([{ type: 'resizeCols', sheet: 's1', sizes: { c1: 120 } }])
    await net.flush()
    const drag = { group: 'drag-1' }
    for (const size of [130.4, 140, 155.6]) {
      void a.session.apply([{ type: 'resizeCols', sheet: 's1', sizes: { c1: size } }], drag)
      await net.flush()
      // The other user sees each step of the drag.
      expect(b.book.sheet('s1').colSizes).toEqual({ c1: Math.round(size) })
    }
    // The client rounds as the server does, so the echo of each op is equal and drops nothing.
    expect(dropped).toEqual([])
    await a.session.undo()
    await net.flush()
    for (const link of [a, b]) expect(link.book.sheet('s1').colSizes).toEqual({ c1: 120 })
    await a.session.undo()
    await net.flush()
    for (const link of [a, b]) expect(link.book.sheet('s1').colSizes).toEqual({})
    await a.session.redo()
    await a.session.redo()
    await net.flush()
    for (const link of [a, b]) expect(link.book.sheet('s1').colSizes).toEqual({ c1: 156 })
    expect(stateOf(a.book)).toEqual(stateOf((await net.server.snapshot('d1')).doc))
  })

  it('starts a new undo step for a new group and for an op without a group', async () => {
    const { net, a } = await setup()
    const resize = (size: number) => ({
      type: 'resizeRows' as const,
      sheet: 's1',
      sizes: { r1: size },
    })
    await a.session.apply([resize(30)], { group: 'g1' })
    await a.session.apply([resize(40)], { group: 'g1' })
    await a.session.apply([resize(50)], { group: 'g2' })
    await a.session.apply([resize(60)])
    await a.session.apply([resize(70)], { group: 'g2' })
    await net.flush()
    const sizes = []
    while (a.session.canUndo) {
      await a.session.undo()
      sizes.push(a.book.sheet('s1').rowSizes['r1'] ?? null)
    }
    expect(sizes).toEqual([60, 50, 40, null])
  })

  it('shows a remote resize while a local op waits, with no reload of the view', async () => {
    const { net, a, b } = await setup()
    const sheet = a.book.sheet('s1')
    void a.session.apply([{ type: 'resizeCols', sheet: 's1', sizes: { c1: 150 } }])
    void b.session.apply([{ type: 'resizeCols', sheet: 's1', sizes: { c2: 60, c1: 90 } }])
    await net.step(b, 'up')
    await net.step(a, 'down')
    // The view keeps its sheet: the op of B is applied on top, and A keeps its own c1 on screen.
    expect(a.book.sheet('s1')).toBe(sheet)
    expect(sheet.colSizes).toEqual({ c1: 150, c2: 60 })
    await net.flush()
    for (const link of [a, b]) expect(link.book.sheet('s1').colSizes).toEqual({ c1: 150, c2: 60 })
  })

  it('keeps ops while offline and sends them again after a reconnect', async () => {
    const { net, a, b } = await setup()
    void a.session.apply([set('r1', 'c2', 1)])
    await net.step(a, 'up')
    net.disconnect(a)
    void a.session.apply([set('r2', 'c2', 2)])
    void b.session.apply([set('r3', 'c2', 3)])
    await net.flush()
    net.connect(a)
    await net.flush()
    expect((await net.server.history('d1')).map(e => e.clientId)).toEqual(['a', 'b', 'a'])
    expect(stateOf(a.book)).toEqual(stateOf(b.book))
    expect(cell(a, 'r3', 'c2')?.value).toBe(3)
  })

  it('shows presence with a color, a lock hint while a user edits, and expires it', async () => {
    let now = 0
    const net = await createNet(doc())
    const a = await net.client('a', { name: 'Ann' })
    const b = await net.client('b', { name: 'Bob', now: () => now })
    const seen: number[] = []
    b.session.onPresence = peers => seen.push(peers.length)
    await net.flush()
    const at = { sheet: 's1', row: 'r1', col: 'c1' }
    a.session.setPresence({ cursor: at, selection: null })
    a.session.setEditing(at)
    await net.flush()
    const [peer] = b.session.peers
    expect(peer).toMatchObject({ clientId: 'a', name: 'Ann', cursor: at, editing: at })
    expect(peer?.color).toMatch(/^#[0-9a-f]{6}$/)
    expect(b.session.lockAt('s1', 'r1', 'c1')?.clientId).toBe('a')
    expect(b.session.lockAt('s1', 'r2', 'c1')).toBeUndefined()
    expect(seen.at(-1)).toBe(1)
    now = 31_000
    expect(b.session.peers).toEqual([])
    net.disconnect(a)
    net.connect(a)
    a.session.setPresence({ cursor: at, selection: null })
    await net.flush()
    expect(b.session.peers).toHaveLength(1)
    net.disconnect(a)
    await net.flush()
    expect(b.session.peers).toEqual([])
  })

  it('undoes only its own ops, and not over a later write of another user', async () => {
    const { net, a, b } = await setup()
    void a.session.apply([set('r1', 'c1', 100), set('r2', 'c1', 200)])
    await net.flush()
    void b.session.apply([set('r2', 'c1', 300)])
    await net.flush()
    void a.session.undo()
    await net.flush()
    for (const link of [a, b]) {
      expect(cell(link, 'r1', 'c1')?.value).toBe(2)
      expect(cell(link, 'r2', 'c1')?.value).toBe(300)
    }
    expect(a.session.canUndo).toBe(false)
  })

  it('redoes an undone change, and a later write of another user wins over the redo', async () => {
    const { net, a, b } = await setup()
    void a.session.apply([set('r1', 'c1', 100), set('r2', 'c1', 200)])
    await net.flush()
    expect(a.session.canRedo).toBe(false)
    const undone = await a.session.undo()
    expect(undone).toEqual([set('r2', 'c1', 3), set('r1', 'c1', 2)])
    await net.flush()
    expect(a.session.canRedo).toBe(true)
    void b.session.apply([set('r2', 'c1', 300)])
    await net.flush()
    const redone = await a.session.redo()
    expect(redone).toEqual([set('r1', 'c1', 100)])
    await net.flush()
    for (const link of [a, b]) {
      expect(cell(link, 'r1', 'c1')?.value).toBe(100)
      expect(cell(link, 'r2', 'c1')?.value).toBe(300)
    }
    expect(a.session.canRedo).toBe(false)
    expect(a.session.canUndo).toBe(true)
    // A new local change clears the redo list.
    await a.session.undo()
    void a.session.apply([set('r3', 'c2', 1)])
    expect(a.session.canRedo).toBe(false)
  })

  it('sends notes and frozen panes as ops; undo gives the old note and panes back', async () => {
    const { net, a, b } = await setup()
    const note: CollabOp = { type: 'setNote', sheet: 's1', row: 'r1', col: 'c1', note: 'Check' }
    void a.session.apply([note, { type: 'freeze', sheet: 's1', rows: 1, cols: 1 }])
    await net.flush()
    for (const link of [a, b]) {
      expect(link.book.sheet('s1').cell('r1', 'c1')?.note).toBe('Check')
      expect(link.book.sheet('s1').frozen).toEqual({ rows: 1, cols: 1 })
    }
    expect(stateOf(a.book)).toEqual(stateOf((await net.server.snapshot('d1')).doc))
    void a.session.undo()
    await net.flush()
    for (const link of [a, b]) {
      expect(link.book.sheet('s1').cell('r1', 'c1')?.note).toBeUndefined()
      expect(link.book.sheet('s1').frozen).toEqual({ rows: 0, cols: 0 })
    }
    // A rebuild of the view from the shadow keeps the panes and the notes.
    void b.session.apply([note, { type: 'freeze', sheet: 's1', rows: 2, cols: 0 }])
    void a.session.apply([set('r1', 'c2', 1)])
    void b.session.apply([{ type: 'deleteRows', sheet: 's1', ids: ['r3'] }])
    await net.flush()
    expect(stateOf(a.book)).toEqual(stateOf(b.book))
    expect(a.book.sheet('s1').frozen).toEqual({ rows: 2, cols: 0 })
  })

  it('ignores an echo of its own presence in a batch, and takes the rest of the batch', async () => {
    const { a } = await setup()
    type Message = Parameters<typeof a.session.receive>[0]
    const state = { cursor: { sheet: 's1', row: 'r1', col: 'c1' }, selection: null, editing: null }
    const peer: Message = {
      v: 1,
      type: 'presence',
      docId: 'd1',
      clientId: 'z',
      name: 'Zed',
      ...state,
    }
    // A replay after a reconnect gives the session its own message. That message has no clientId.
    const echo = {
      v: 1,
      type: 'presence',
      docId: 'd1',
      name: 'Ann',
      ...state,
    } as unknown as Message
    const own: Message = { ...peer, clientId: 'a', name: 'Ann' }
    const batch = [echo, own, peer, peer]
    expect(() => {
      for (const m of batch) a.session.receive(m)
    }).not.toThrow()
    expect(a.session.peers.map(p => p.clientId)).toEqual(['z'])
  })

  it('ignores a snapshot with a seq below the seq that the view holds', async () => {
    const { net, a } = await setup()
    void a.session.apply([set('r3', 'c1', 10)])
    await net.flush()
    expect(a.session.seq).toBe(1)
    a.session.receive({ v: 1, type: 'snapshot', docId: 'd1', seq: 0, doc: doc() })
    expect(a.session.seq).toBe(1)
    expect(cell(a, 'r3', 'c1')?.value).toBe(10)
  })

  it('tells the view about the ops of other users', async () => {
    const { net, a, b } = await setup()
    const seen: CollabOp[][] = []
    a.session.onRemote = ops => seen.push(ops)
    void a.session.apply([set('r1', 'c2', 1)])
    void b.session.apply([set('r2', 'c2', 2)])
    await net.flush()
    expect(seen).toEqual([[set('r2', 'c2', 2)]])
  })
})
