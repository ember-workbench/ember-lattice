import is from '@sindresorhus/is'
import type { CellChange, CellValue, FormulaEngine, SheetOp } from '@ember-lattice/formula'
import { DocModel } from './model'
import type { CollabStore, LogEntry } from './store'
import { parseClientMessage } from './wire'
import type { ClientMessage, CollabDoc, CollabOp, Presence, ServerMessage } from './wire'

export interface DocServerOptions {
  store: CollabStore
  /** Makes a new engine for each open doc, for example `createIronCalcEngine`. */
  engine: () => Promise<FormulaEngine>
  /** Saves a snapshot after each N sequenced submits. Default 100. */
  snapshotEvery?: number
}

/** One client link. The transport calls `receive` for each message and `close` at the end. */
export interface Connection {
  /** Takes one parsed JSON message. It never throws; the promise ends after the server acts. */
  receive(input: unknown): Promise<void>
  close(): void
}

interface Conn {
  send: (message: ServerMessage) => void
  doc?: OpenDoc
  clientId?: string
  name?: string
  closed: boolean
}

interface OpenDoc {
  id: string
  seq: number
  model: DocModel
  engine: FormulaEngine
  /** `clientId opId` to seq, so a resent submit is applied once. */
  done: Map<string, number>
  conns: Set<Conn>
  presence: Map<string, { name: string; state: Presence; conn: Conn }>
  queue: Promise<unknown>
  /** The model and the engine have an op that the log does not have. */
  stale: boolean
}

export interface DocServer {
  /** Makes a new doc at seq 0. */
  create(docId: string, doc: CollabDoc): Promise<void>
  connect(send: (message: ServerMessage) => void): Connection
  /** The current doc, with the computed values. */
  snapshot(docId: string): Promise<{ seq: number; doc: CollabDoc }>
  /** The op log: the version history. */
  history(docId: string): Promise<LogEntry[]>
  /** The doc as it was after `seq`, from the nearest snapshot and the log. */
  docAt(docId: string, seq: number): Promise<CollabDoc>
}

/** The ops of the model only: the engine does not get them. */
const MODEL_OPS = new Set(['setNote', 'freeze', 'resizeCols', 'resizeRows'])

const key = (clientId: string, opId: string) => `${clientId} ${opId}`

/** The doc ID of a message that does not parse, for its reject. */
const docIdOf = (input: unknown): string =>
  is.plainObject(input) && is.string(input['docId']) ? input['docId'] : ''

/**
 * The op log server for sheet docs (plan 8.4). The server holds the truth: it orders the
 * submits, applies each op that still fits the current state, recalcs with the engine and
 * sends the applied ops and the changes to every client. It has no transport; see
 * `attachSocket` for a WebSocket.
 */
export function createDocServer(options: DocServerOptions): DocServer {
  const { store, snapshotEvery = 100 } = options
  const docs = new Map<string, Promise<OpenDoc | undefined>>()

  async function rebuild(docId: string, upTo?: number) {
    const snap = await store.snapshot(docId, upTo)
    if (!snap) return undefined
    const model = new DocModel(snap.doc, snap.axes)
    const entries = await store.entries(docId, snap.seq, upTo)
    for (const entry of entries) {
      const read = new Map<string, CellValue | undefined>()
      for (const op of entry.ops) model.apply(op, read)
      model.take(entry.changes)
    }
    return { model, seq: entries.at(-1)?.seq ?? snap.seq, entries }
  }

  async function open(docId: string): Promise<OpenDoc | undefined> {
    const built = await rebuild(docId)
    if (!built) return undefined
    const engine = await options.engine()
    await engine.load(built.model.sheetDoc())
    if (engine.watch) built.model.take(await engine.watch(null))
    // All entries, so a resend after a restart is applied once also when a snapshot holds it.
    const all = await store.entries(docId, 0)
    const done = new Map(all.map(e => [key(e.clientId, e.opId), e.seq]))
    return {
      id: docId,
      seq: built.seq,
      model: built.model,
      engine,
      done,
      conns: new Set(),
      presence: new Map(),
      queue: Promise.resolve(),
      stale: false,
    }
  }

  function get(docId: string) {
    let doc = docs.get(docId)
    if (!doc) {
      doc = open(docId)
      docs.set(docId, doc)
      // A doc that does not exist yet can be made later.
      // An open that failed (the store or the engine is down) can work later.
      const forget = () => docs.delete(docId)
      void doc.then(d => d ?? forget(), forget)
    }
    return doc
  }

  /** Runs `fn` after the earlier work on the doc, one at a time. */
  function serial<T>(doc: OpenDoc, fn: () => Promise<T> | T): Promise<T> {
    const next = doc.queue.then(async () => {
      if (doc.stale) await restore(doc)
      return fn()
    })
    doc.queue = next.catch(() => undefined)
    return next
  }

  /** Goes back to the state of the log. */
  async function restore(doc: OpenDoc) {
    doc.stale = true
    const { model, entries } = (await rebuild(doc.id))!
    await doc.engine.load(model.sheetDoc())
    if (doc.engine.watch) model.take(await doc.engine.watch(null))
    doc.model = model
    doc.stale = false
    // A store can save an entry and then fail (the link to the database broke): it counts.
    for (const entry of entries) if (entry.seq > doc.seq) publish(doc, entry)
  }

  /** The log has the entry: the doc has it too, and each client gets it. */
  function publish(doc: OpenDoc, entry: LogEntry) {
    doc.seq = entry.seq
    doc.done.set(key(entry.clientId, entry.opId), entry.seq)
    for (const c of doc.conns) c.send({ v: 1, type: 'ops', docId: doc.id, ...entry })
  }

  /** The entries after `since`, or undefined when the client must load a snapshot. */
  async function missedEntries(doc: OpenDoc, since: number | null) {
    if (since === null) return undefined
    const missed = since > doc.seq ? [] : await store.entries(doc.id, since)
    // A store can drop old entries: then the client loads a snapshot.
    return missed.length === doc.seq - since ? missed : undefined
  }

  /** Takes a link off its doc, and tells the other clients. */
  function leave(conn: Conn) {
    const { doc, clientId } = conn
    if (!doc || clientId === undefined) return
    doc.conns.delete(conn)
    conn.doc = undefined
    if (doc.presence.get(clientId)?.conn === conn) doc.presence.delete(clientId)
    for (const c of doc.conns) c.send({ v: 1, type: 'leave', docId: doc.id, clientId })
  }

  async function join(conn: Conn, doc: OpenDoc, m: Extract<ClientMessage, { type: 'join' }>) {
    if (conn.closed) return
    // A link has one doc and one client ID at a time.
    if (conn.doc !== doc || conn.clientId !== m.clientId) leave(conn)
    conn.doc = doc
    conn.clientId = m.clientId
    conn.name = m.name ?? m.clientId
    doc.conns.add(conn)
    const v = 1 as const
    const missed = await missedEntries(doc, m.sinceSeq)
    if (missed) for (const e of missed) conn.send({ v, type: 'ops', docId: doc.id, ...e })
    else conn.send({ v, type: 'snapshot', docId: doc.id, seq: doc.seq, doc: doc.model.toDoc() })
    for (const [clientId, p] of doc.presence) {
      if (clientId !== m.clientId) {
        conn.send({ v, type: 'presence', docId: doc.id, clientId, name: p.name, ...p.state })
      }
    }
  }

  /** Applies the ops that fit the model now, and gives them. */
  function applyFitting(doc: OpenDoc, submitted: CollabOp[]): CollabOp[] {
    const read = new Map<string, CellValue | undefined>()
    return submitted.flatMap(op => {
      const fit = doc.model.normalize(op)
      if (!fit) return []
      doc.model.apply(fit, read)
      return [fit]
    })
  }

  /** The changes of the engine, or undefined when the engine refused an op. */
  async function recalc(doc: OpenDoc, ops: CollabOp[]): Promise<CellChange[] | undefined> {
    try {
      // Notes, panes and sizes are model ops only: the engine does not know them.
      const engineOps = ops.filter((o): o is SheetOp => !MODEL_OPS.has(o.type))
      return engineOps.length ? await doc.engine.apply(engineOps) : []
    } catch {
      return undefined
    }
  }

  async function append(doc: OpenDoc, entry: LogEntry) {
    try {
      await store.append(doc.id, entry)
    } catch (error) {
      // The log is the truth: without the entry, the submit did not occur.
      doc.stale = true
      throw error
    }
    publish(doc, entry)
  }

  async function saveSnapshot(doc: OpenDoc) {
    const snapshot = { seq: doc.seq, doc: doc.model.toDoc(), axes: doc.model.axes() }
    try {
      await store.saveSnapshot(doc.id, snapshot)
    } catch (error) {
      // The clients have the ops, and the log has them too. A later snapshot can save.
      console.error(`Lattice: the snapshot ${doc.seq} of "${doc.id}" did not save.`, error)
    }
  }

  async function submit(conn: Conn, doc: OpenDoc, m: Extract<ClientMessage, { type: 'submit' }>) {
    const { clientId, opId } = m
    const v = 1 as const
    const seen = doc.done.get(key(clientId, opId))
    if (seen !== undefined) {
      conn.send({ v, type: 'ack', docId: doc.id, opId, seq: seen })
      return
    }
    const ops = applyFitting(doc, m.ops)
    if (ops.length === 0) {
      conn.send({ v, type: 'reject', docId: doc.id, opId, reason: 'conflict' })
      return
    }
    const changes = await recalc(doc, ops)
    if (!changes) {
      // The engine refused an op. Go back to the state of the log, and reject the submit.
      await restore(doc)
      conn.send({ v, type: 'reject', docId: doc.id, opId, reason: 'invalid' })
      return
    }
    doc.model.take(changes)
    const entry: LogEntry = { seq: doc.seq + 1, clientId, opId, ops, changes }
    await append(doc, entry)
    if (entry.seq % snapshotEvery === 0) await saveSnapshot(doc)
  }

  function presence(conn: Conn, doc: OpenDoc, m: Extract<ClientMessage, { type: 'presence' }>) {
    const clientId = conn.clientId!
    const name = conn.name ?? clientId
    const state: Presence = { cursor: m.cursor, selection: m.selection, editing: m.editing }
    doc.presence.set(clientId, { name, state, conn })
    for (const c of doc.conns) {
      if (c.clientId !== clientId) {
        c.send({ v: 1, type: 'presence', docId: doc.id, clientId, name, ...state })
      }
    }
  }

  /** Runs one message. Gives the reason when the server does not take it. */
  async function dispatch(conn: Conn, m: ClientMessage): Promise<string | undefined> {
    const doc = await get(m.docId)
    if (!doc) return 'unknown_doc'
    if (m.type === 'join') await serial(doc, () => join(conn, doc, m))
    else if (conn.doc !== doc) return 'not_joined'
    else if (m.type === 'presence') presence(conn, doc, m)
    else if (m.clientId !== conn.clientId) return 'not_joined'
    else await serial(doc, () => submit(conn, doc, m))
    return undefined
  }

  return {
    async create(docId, doc) {
      const model = new DocModel(doc)
      await store.saveSnapshot(docId, { seq: 0, doc: model.toDoc(), axes: model.axes() })
    },

    connect(send) {
      const conn: Conn = {
        closed: false,
        send(message) {
          if (conn.closed) return
          try {
            send(message)
          } catch {
            // The socket is gone. The other links must still get their messages.
            close()
          }
        },
      }
      function close() {
        conn.closed = true
        leave(conn)
      }
      const reject = (docId: string, opId: string | null, reason: string) =>
        conn.send({ v: 1, type: 'reject', docId, opId, reason })
      async function handle(input: unknown): Promise<void> {
        const parsed = parseClientMessage(input)
        if (!parsed.ok) return reject(docIdOf(input), null, 'bad_message')
        const m = parsed.message
        const opId = m.type === 'submit' ? m.opId : null
        try {
          const reason = await dispatch(conn, m)
          if (reason) reject(m.docId, opId, reason)
        } catch {
          reject(m.docId, opId, 'server_error')
        }
      }
      let chain = Promise.resolve()
      return {
        receive(input) {
          // The messages of one link run in order, also when the transport does not wait.
          const run = chain.then(() => handle(input))
          chain = run
          return run
        },
        close,
      }
    },

    async snapshot(docId) {
      const doc = await get(docId)
      if (!doc) throw new Error(`Lattice: no doc "${docId}"`)
      return serial(doc, () => ({ seq: doc.seq, doc: doc.model.toDoc() }))
    },

    history: docId => store.entries(docId, 0),

    async docAt(docId, seq) {
      const built = await rebuild(docId, seq)
      if (!built) throw new Error(`Lattice: no doc "${docId}" at seq ${seq}`)
      return built.model.toDoc()
    },
  }
}
