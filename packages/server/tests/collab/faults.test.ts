// The doc server when a part of it fails: the store, the engine or a socket.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDocServer, createMemoryStore } from '../../src/index'
import type { CollabDoc, CollabOp, CollabStore, DocServer, ServerMessage } from '../../src/index'
import { newEngine } from '../../../formula-ironcalc/tests/load.ts'

const doc = (): CollabDoc => ({
  sheets: [
    {
      id: 's1',
      name: 'Sheet1',
      rows: ['r1', 'r2'],
      cols: ['c1'],
      cells: [{ row: 'r2', col: 'c1', formula: '={{c1,r1}}*2' }],
    },
  ],
})
const set = (value: number): CollabOp => ({
  type: 'setCell',
  sheet: 's1',
  row: 'r1',
  col: 'c1',
  value,
})

/** A store whose methods fail while their name is in `down`. */
function shakyStore() {
  const store = createMemoryStore()
  const down = new Set<keyof CollabStore>()
  const shaky = Object.fromEntries(
    Object.entries(store).map(([name, method]) => [
      name,
      async (...args: never[]) => {
        if (down.has(name as keyof CollabStore)) throw new Error(`${name} is down`)
        return (method as (...args: never[]) => unknown)(...args)
      },
    ]),
  ) as unknown as CollabStore
  return { down, store: shaky }
}

async function join(server: DocServer, clientId: string, docId = 'd1') {
  const inbox: ServerMessage[] = []
  const conn = server.connect(m => inbox.push(m))
  await conn.receive({ v: 1, type: 'join', docId, clientId, sinceSeq: null })
  const submit = (opId: string, ops: CollabOp[], doc = docId, client = clientId) =>
    conn.receive({ v: 1, type: 'submit', docId: doc, clientId: client, opId, baseSeq: 0, ops })
  return { inbox, conn, submit }
}

describe('a doc server with a fault', () => {
  afterEach(() => vi.restoreAllMocks())

  it('goes back to the log when the store does not take an entry', async () => {
    const { down, store } = shakyStore()
    const server = createDocServer({ store, engine: newEngine })
    await server.create('d1', doc())
    const a = await join(server, 'a')
    down.add('append')
    await a.submit('a1', [set(5)])
    expect(a.inbox.at(-1)).toMatchObject({ type: 'reject', opId: 'a1', reason: 'server_error' })
    down.clear()
    const before = await server.snapshot('d1')
    expect(before.seq).toBe(0)
    // The value of r1 is not in the doc.
    expect(before.doc.sheets[0]!.cells.map(c => [c.row, c.computed])).toEqual([['r2', 0]])
    // The client can send the same op again, and the seq has no gap.
    await a.submit('a1', [set(6)])
    expect(a.inbox.at(-1)).toMatchObject({
      type: 'ops',
      seq: 1,
      changes: expect.arrayContaining([{ sheet: 's1', row: 'r2', col: 'c1', value: 12 }]),
    })
  })

  it('keeps an entry that the store saved before it failed', async () => {
    const store = createMemoryStore()
    let isDown = true
    const lossy: CollabStore = {
      ...store,
      async append(docId, entry) {
        await store.append(docId, entry)
        if (isDown) throw new Error('the link to the database broke')
      },
    }
    const server = createDocServer({ store: lossy, engine: newEngine })
    await server.create('d1', doc())
    const a = await join(server, 'a')
    const b = await join(server, 'b')
    await a.submit('a1', [set(5)])
    isDown = false
    await b.submit('b1', [set(6)])
    expect(b.inbox.slice(1)).toMatchObject([
      { type: 'ops', seq: 1, opId: 'a1' },
      { type: 'ops', seq: 2, opId: 'b1' },
    ])
    expect((await store.entries('d1', 0)).map(e => e.seq)).toEqual([1, 2])
    await a.submit('a1', [set(5)])
    expect(a.inbox.at(-1)).toMatchObject({ type: 'ack', opId: 'a1', seq: 1 })
  })

  it('goes on when a snapshot does not save: the log has all the ops', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { down, store } = shakyStore()
    const server = createDocServer({ store, engine: newEngine, snapshotEvery: 1 })
    await server.create('d1', doc())
    const a = await join(server, 'a')
    down.add('saveSnapshot')
    await a.submit('a1', [set(5)])
    expect(a.inbox.at(-1)).toMatchObject({ type: 'ops', seq: 1 })
    expect(errors).toHaveBeenCalledTimes(1)
  })

  it('opens a doc again after an open that failed', async () => {
    const { down, store } = shakyStore()
    const server = createDocServer({ store, engine: newEngine })
    await server.create('d1', doc())
    down.add('snapshot')
    const early = await join(server, 'a')
    expect(early.inbox).toMatchObject([{ type: 'reject', reason: 'server_error' }])
    down.clear()
    const a = await join(server, 'a')
    expect(a.inbox).toMatchObject([{ type: 'snapshot', seq: 0 }])
  })

  it('sends to the other clients when one socket throws, and closes that link', async () => {
    const server = createDocServer({ store: createMemoryStore(), engine: newEngine })
    await server.create('d1', doc())
    let broken = false
    const bad = server.connect(() => {
      if (broken) throw new Error('the socket is closed')
    })
    await bad.receive({ v: 1, type: 'join', docId: 'd1', clientId: 'bad', sinceSeq: null })
    const a = await join(server, 'a')
    broken = true
    await a.submit('a1', [set(1)])
    await a.submit('a2', [set(2)])
    expect(a.inbox.map(m => m.type)).toEqual(['snapshot', 'leave', 'ops', 'ops'])
    expect(a.inbox.at(-1)).toMatchObject({ seq: 2 })
  })
})

describe('a link that joins again', () => {
  it('leaves the doc of before', async () => {
    const server = createDocServer({ store: createMemoryStore(), engine: newEngine })
    await server.create('d1', doc())
    await server.create('d2', doc())
    const a = await join(server, 'a')
    const b = await join(server, 'b')
    await b.conn.receive({ v: 1, type: 'join', docId: 'd2', clientId: 'b', sinceSeq: null })
    expect(a.inbox.at(-1)).toMatchObject({ type: 'leave', docId: 'd1', clientId: 'b' })
    await a.submit('a1', [set(1)])
    expect(b.inbox.some(m => m.type === 'ops')).toBe(false)
    // A new client ID on the same doc: the others see that the first one is gone.
    const presence = { v: 1, type: 'presence', docId: 'd1', cursor: null, selection: null }
    const c = await join(server, 'c')
    await c.conn.receive({ ...presence, editing: null })
    await c.conn.receive({ v: 1, type: 'join', docId: 'd1', clientId: 'c2', sinceSeq: null })
    expect(a.inbox.at(-1)).toMatchObject({ type: 'leave', clientId: 'c' })
    // The same client joins again after a short break: no leave.
    const count = a.inbox.length
    await c.conn.receive({ v: 1, type: 'join', docId: 'd1', clientId: 'c2', sinceSeq: 0 })
    expect(a.inbox).toHaveLength(count)
  })

  it('does not come back when the join ends after the close', async () => {
    const server = createDocServer({ store: createMemoryStore(), engine: newEngine })
    await server.create('d1', doc())
    const a = await join(server, 'a')
    const inbox: ServerMessage[] = []
    const conn = server.connect(m => inbox.push(m))
    const joining = conn.receive({ v: 1, type: 'join', docId: 'd1', clientId: 'x', sinceSeq: null })
    const presence = { v: 1, type: 'presence', docId: 'd1', cursor: null, selection: null }
    const showing = conn.receive({ ...presence, editing: null })
    conn.close()
    await Promise.all([joining, showing])
    await a.submit('a1', [set(1)])
    expect(inbox).toEqual([])
    // The link is not on the doc, so the other clients do not see it.
    expect(a.inbox.map(m => m.type)).toEqual(['snapshot', 'ops'])
    const b = await join(server, 'b')
    expect(b.inbox.map(m => m.type)).toEqual(['snapshot'])
  })
})

describe('the doc with a style ID that each object has', () => {
  it('has no style for an ID that is not in `styles`', async () => {
    const server = createDocServer({ store: createMemoryStore(), engine: newEngine })
    const input = doc()
    input.sheets[0]!.cells.push({ row: 'r1', col: 'c1', value: 1, style: 'constructor' })
    await server.create('d1', input)
    const { doc: out } = await server.snapshot('d1')
    expect(out.styles).toEqual({})
    expect(out.sheets[0]!.cells.every(c => c.style === undefined)).toBe(true)
  })
})
