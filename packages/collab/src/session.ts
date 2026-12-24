import is from '@sindresorhus/is'
import { fitSize, Workbook } from '@ember-lattice/sheet'
import type { WorkbookDoc } from '@ember-lattice/sheet'
import type { CellChange, CellRef, FormulaEngine, RangeRef, SheetOp } from '@ember-lattice/formula'
import type { ClientMessage, CollabDoc, CollabOp, Presence, ServerMessage } from './wire.ts'

/** Sends client messages. The app gives server messages to `session.receive`. */
export interface Transport {
  send(message: ClientMessage): void
}

/** Another user on the doc. */
export interface Peer extends Presence {
  clientId: string
  name: string
  color: string
  /** The time of the last presence message, from `now()`. */
  seen: number
}

export interface CollabSessionOptions {
  /** The view: the sheet model that the user sees and edits. */
  doc: Workbook
  transport: Transport
  docId: string
  clientId: string
  name?: string
  /** The seq of `doc` when the app loaded it itself. Without it, the session loads a snapshot. */
  seq?: number
  /** A peer without a presence message for this time (ms) goes away. Default 30 s. */
  presenceTimeout?: number
  now?: () => number
  /** The server or a rebase dropped these local ops (for example, an edit to a deleted row). */
  onDrop?: (ops: CollabOp[], reason: string) => void
  /** The ops of another user are in the view now. */
  onRemote?: (ops: CollabOp[]) => void
  /** The peers changed. Put them in tracked state to render cursors and lock hints. */
  onPresence?: (peers: Peer[]) => void
  onError?: (error: unknown) => void
}

interface Pending {
  opId: string
  ops: CollabOp[]
}

const COLORS = [
  '#d1495b',
  '#2e86ab',
  '#3b8b3b',
  '#c77d0a',
  '#7b4fa8',
  '#a1533f',
  '#16808a',
  '#b5397b',
]

function colorOf(clientId: string): string {
  let h = 0
  for (const ch of clientId) h = (h * 31 + ch.charCodeAt(0)) | 0
  return COLORS[Math.abs(h) % COLORS.length]!
}

const nullEngine: FormulaEngine = {
  load: async () => {},
  apply: async () => [],
  evaluate: async () => null,
  functions: () => [],
}

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (is.array(a) && is.array(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]))
  if (is.plainObject(a) && is.plainObject(b)) {
    const keys = Object.keys(a).filter(k => a[k] !== undefined)
    const other = Object.keys(b).filter(k => b[k] !== undefined)
    return keys.length === other.length && keys.every(k => equal(a[k], b[k]))
  }
  return false
}

const STRUCTURAL = new Set([
  'insertRows',
  'deleteRows',
  'insertCols',
  'deleteCols',
  'addSheet',
  'removeSheet',
  'renameSheet',
])

type ResizeOp = Extract<CollabOp, { type: 'resizeCols' | 'resizeRows' }>

const isResize = (op: CollabOp): op is ResizeOp =>
  op.type === 'resizeCols' || op.type === 'resizeRows'

/** The sizes that a resize op sets, as keys, or nothing for another op. */
const sizeKeys = (op: CollabOp): string[] =>
  isResize(op) ? Object.keys(op.sizes).map(id => `${op.type} ${op.sheet} ${id}`) : []

/** The cell that a `setCell` op writes, as a key, or nothing for another op. */
const cellKey = (op: CollabOp): string[] =>
  op.type === 'setCell' ? [`${op.sheet} ${op.row} ${op.col}`] : []

/** The model as a doc, with the computed values. */
export function toDoc(book: Workbook): CollabDoc {
  return {
    sheets: book.sheets.map(s => ({
      id: s.id,
      name: s.name,
      rows: [...s.rows],
      cols: [...s.cols],
      cells: [...s.entries()].map(([row, col, c]) => ({ row, col, ...c })),
      merges: s.merges.map(m => structuredClone(m)),
      frozen: { ...s.frozen },
      colSizes: { ...s.colSizes },
      rowSizes: { ...s.rowSizes },
    })),
    names: Object.entries(book.names).map(([name, ref]) => ({ name, ref })),
    styles: Object.fromEntries(book.styles),
  }
}

/** Loads the model at once; the engine loads after. Sets the computed values of the doc. */
function load(book: Workbook, doc: CollabDoc): Promise<void> {
  const done = book.load(doc as WorkbookDoc)
  for (const s of doc.sheets) {
    const sheet = book.sheet(s.id)
    for (const c of s.cells) {
      if (c.formula && c.computed !== undefined)
        sheet.updateCell(c.row, c.col, { computed: c.computed })
    }
  }
  return done
}

function take(book: Workbook, changes: CellChange[]) {
  for (const { sheet, row, col, value } of changes) {
    const s = book.sheets.find(x => x.id === sheet)
    if (s?.cell(row, col)) s.updateCell(row, col, { computed: value })
  }
}

/** The op if it fits the model now, else null. The server uses the same rules. */
function fits(book: Workbook, op: CollabOp): CollabOp | null {
  const sheet = (id: string) => book.sheets.find(s => s.id === id)
  const nameUsed = (name: string, except?: string) =>
    book.sheets.some(s => s.id !== except && s.name.toLowerCase() === name.toLowerCase())
  switch (op.type) {
    case 'setCell':
    case 'setNote': {
      const s = sheet(op.sheet)
      return s?.rows.includes(op.row) && s.cols.includes(op.col) ? op : null
    }
    case 'freeze':
      return sheet(op.sheet) ? op : null
    case 'resizeCols':
    case 'resizeRows': {
      // Only live IDs, clamped and rounded, as the server applies it: the echo is then equal.
      const cols = op.type === 'resizeCols'
      const ids = cols ? sheet(op.sheet)?.cols : sheet(op.sheet)?.rows
      const sizes = Object.entries(op.sizes)
        .filter(([id]) => ids?.includes(id))
        .map(([id, size]) => [id, size === null ? null : fitSize(cols ? 'col' : 'row', size)])
      return sizes.length ? { ...op, sizes: Object.fromEntries(sizes) } : null
    }
    case 'insertRows':
    case 'insertCols': {
      const ids = op.type === 'insertRows' ? sheet(op.sheet)?.rows : sheet(op.sheet)?.cols
      if (!ids || op.ids.some(id => ids.includes(id))) return null
      return op.before === null || ids.includes(op.before) ? op : null
    }
    case 'deleteRows':
    case 'deleteCols': {
      const ids = op.type === 'deleteRows' ? sheet(op.sheet)?.rows : sheet(op.sheet)?.cols
      const keep = [...new Set(op.ids)].filter(id => ids?.includes(id))
      if (keep.length === 0) return null
      return keep.length === op.ids.length ? op : { ...op, ids: keep }
    }
    case 'setFormat':
    case 'setStyle':
    case 'merge':
    case 'unmerge':
      return sheet(op.range.sheet)?.bounds(op.range) ? op : null
    case 'setName':
      return op
    case 'addSheet':
      return sheet(op.id) || nameUsed(op.name) ? null : op
    case 'removeSheet':
      return sheet(op.id) && book.sheets.length > 1 ? op : null
    case 'renameSheet':
      return sheet(op.id) && !nameUsed(op.name, op.id) ? op : null
  }
}

const sameRange = (a: RangeRef, b: { start: CellRef | RangeRef['start']; end: RangeRef['end'] }) =>
  a.start.row === b.start.row &&
  a.start.col === b.start.col &&
  a.end.row === b.end.row &&
  a.end.col === b.end.col

/** The ops that undo `op` on the model as it is now. A delete has no inverse in this part. */
function inverseOf(book: Workbook, op: CollabOp): CollabOp[] {
  switch (op.type) {
    case 'setNote': {
      const note = book.sheet(op.sheet).cell(op.row, op.col)?.note ?? null
      return [{ ...op, note }]
    }
    case 'freeze':
      return [{ type: 'freeze', sheet: op.sheet, ...book.sheet(op.sheet).frozen }]
    case 'resizeCols':
    case 'resizeRows': {
      const sheet = book.sheet(op.sheet)
      const old = op.type === 'resizeCols' ? sheet.colSizes : sheet.rowSizes
      const sizes = Object.keys(op.sizes).map(id => [id, Object.hasOwn(old, id) ? old[id]! : null])
      return [{ ...op, sizes: Object.fromEntries(sizes) }]
    }
    case 'setCell': {
      const c = book.sheet(op.sheet).cell(op.row, op.col)
      const back: SheetOp = { type: 'setCell', sheet: op.sheet, row: op.row, col: op.col }
      if (c?.formula) back.formula = c.formula
      else if (c?.value !== undefined) back.value = c.value
      return [back]
    }
    case 'insertRows':
      return [{ type: 'deleteRows', sheet: op.sheet, ids: op.ids }]
    case 'insertCols':
      return [{ type: 'deleteCols', sheet: op.sheet, ids: op.ids }]
    case 'merge':
    case 'unmerge': {
      const same = book.sheet(op.range.sheet).merges.filter(m => sameRange(op.range, m)).length
      const remerge = Array.from({ length: same }, (): SheetOp => ({
        type: 'merge',
        range: op.range,
      }))
      return op.type === 'merge' ? [{ type: 'unmerge', range: op.range }, ...remerge] : remerge
    }
    case 'setFormat':
    case 'setStyle': {
      const sheet = book.sheet(op.range.sheet)
      return [...sheet.cellsOf(op.range)].map(([row, col]): SheetOp => {
        const range = { sheet: sheet.id, start: { row, col }, end: { row, col } }
        const c = sheet.cell(row, col)
        if (op.type === 'setFormat') return { type: 'setFormat', range, format: c?.format ?? null }
        return { type: 'setStyle', range, style: (c?.style && book.styles.get(c.style)) || null }
      })
    }
    case 'setName':
      return [
        {
          type: 'setName',
          name: op.name,
          ref: Object.hasOwn(book.names, op.name) ? book.names[op.name]! : null,
        },
      ]
    case 'addSheet':
      return [{ type: 'removeSheet', id: op.id }]
    case 'renameSheet':
      return [{ type: 'renameSheet', id: op.id, name: book.sheet(op.id).name }]
    case 'deleteRows':
    case 'deleteCols':
    case 'removeSheet':
      return []
  }
}

/**
 * A live link from a `Workbook` to the collab server (plan 8.4). Local ops change the view at
 * once and go to the server. The session keeps a shadow model that holds only the server
 * state. When a server op conflicts with a pending local op, the view loads the shadow again
 * and applies the pending ops on top: the result is what the server makes when the pending
 * ops arrive.
 */
export class CollabSession {
  readonly doc: Workbook
  /** The server state only. Its engine computes nothing: it takes the server values. */
  readonly #shadow = new Workbook(nullEngine)
  readonly #transport: Transport
  readonly #docId: string
  readonly #clientId: string
  readonly #name: string | undefined
  readonly #timeout: number
  readonly #now: () => number
  onDrop: ((ops: CollabOp[], reason: string) => void) | undefined
  onRemote: ((ops: CollabOp[]) => void) | undefined
  onPresence: ((peers: Peer[]) => void) | undefined
  onError: (error: unknown) => void
  #seq: number | null = null
  #pending: Pending[] = []
  #undo: CollabOp[][] = []
  #redo: CollabOp[][] = []
  /** The group of the last undo step, while the next apply can add to it. */
  #group: string | undefined
  /** The view can have computed values that differ from the shadow. */
  #dirty = false
  #online = false
  #me: Presence = { cursor: null, selection: null, editing: null }
  #timer: ReturnType<typeof setInterval> | undefined
  #work = new Set<Promise<unknown>>()
  #opPrefix = Math.random().toString(36).slice(2, 8)
  #opCount = 0
  #ready!: () => void
  /** Ends when the view holds the server doc. */
  readonly ready: Promise<void> = new Promise(resolve => (this.#ready = resolve))
  #peerMap = new Map<string, Peer>()

  constructor(options: CollabSessionOptions) {
    this.doc = options.doc
    this.#transport = options.transport
    this.#docId = options.docId
    this.#clientId = options.clientId
    this.#name = options.name
    this.#timeout = options.presenceTimeout ?? 30_000
    this.#now = options.now ?? Date.now
    this.onDrop = options.onDrop
    this.onRemote = options.onRemote
    this.onPresence = options.onPresence
    this.onError = options.onError ?? (e => console.error(e))
    if (options.seq !== undefined) {
      this.#seq = options.seq
      this.#track(load(this.#shadow, toDoc(this.doc)))
      this.#ready()
    }
  }

  /** The last server seq that the view holds, or null before the first snapshot. */
  get seq(): number | null {
    return this.#seq
  }

  /** The count of local submits that the server did not sequence yet. */
  get pending(): number {
    return this.#pending.length
  }

  get canUndo(): boolean {
    return this.#undo.some(ops => ops.length > 0)
  }

  get canRedo(): boolean {
    return this.#redo.some(ops => ops.length > 0)
  }

  /** The other users with a presence that did not expire. */
  get peers(): Peer[] {
    const now = this.#now()
    return [...this.#peerMap.values()].filter(p => now - p.seen <= this.#timeout)
  }

  #setPeers(peers: Map<string, Peer>) {
    this.#peerMap = peers
    this.onPresence?.(this.peers)
  }

  /** The user in edit mode on this cell, if there is one: a soft lock hint. */
  lockAt(sheet: string, row: string, col: string): Peer | undefined {
    return this.peers.find(
      p => p.editing?.sheet === sheet && p.editing.row === row && p.editing.col === col,
    )
  }

  /** Waits for the engine work of the view and the shadow. */
  async settled(): Promise<void> {
    while (this.#work.size) await Promise.all([...this.#work])
  }

  #track(p: Promise<unknown>) {
    const done = p.catch(this.onError).finally(() => this.#work.delete(done))
    this.#work.add(done)
    return done
  }

  #send(message: ClientMessage) {
    if (this.#online) this.#transport.send(message)
  }

  #submit(p: Pending) {
    this.#send({
      v: 1,
      type: 'submit',
      docId: this.#docId,
      clientId: this.#clientId,
      opId: p.opId,
      baseSeq: this.#seq ?? 0,
      ops: p.ops,
    })
  }

  /** Call when the transport connects (also after a reconnect). */
  open(): void {
    this.#online = true
    const join: ClientMessage = {
      v: 1,
      type: 'join',
      docId: this.#docId,
      clientId: this.#clientId,
      sinceSeq: this.#seq,
    }
    if (this.#name !== undefined) join.name = this.#name
    this.#send(join)
    for (const p of this.#pending) this.#submit(p)
    if (this.#me.cursor || this.#me.selection || this.#me.editing) this.#sendPresence()
    clearInterval(this.#timer)
    // A heartbeat, so the presence of this user does not expire for the others.
    this.#timer = setInterval(() => {
      if (this.#me.cursor || this.#me.selection || this.#me.editing) this.#sendPresence()
      this.#setPeers(
        new Map([...this.#peerMap].filter(([, p]) => this.#now() - p.seen <= this.#timeout)),
      )
    }, this.#timeout / 2)
  }

  /** Call when the transport disconnects. Local ops wait for the next `open`. */
  close(): void {
    this.#online = false
    clearInterval(this.#timer)
    this.#setPeers(new Map())
  }

  /**
   * Applies local ops at once and sends them. Ops that do not fit the view now are skipped.
   * Each apply is one undo step. Applies in a row with the same `group` (for example each op
   * of one resize drag) are one undo step: the undo goes back to the state before the first.
   */
  async apply(ops: CollabOp[], options: { group?: string } = {}): Promise<void> {
    const { work, applied } = this.#local(ops, this.#undo, options.group)
    if (applied.length) this.#redo = []
    await work
  }

  /**
   * Undoes the last local change that still has an effect. Later writes of others stay. Gives
   * the applied ops, so the view can show the cells again.
   */
  undo(): Promise<CollabOp[]> {
    return this.#step(this.#undo, this.#redo)
  }

  /** Applies the last undone change again. A later write of another user wins over it. */
  redo(): Promise<CollabOp[]> {
    return this.#step(this.#redo, this.#undo)
  }

  async #step(from: CollabOp[][], to: CollabOp[][]): Promise<CollabOp[]> {
    this.#group = undefined
    while (from.length) {
      const { work, applied } = this.#local(from.pop()!, to)
      // For example, another user deleted the row of the change: go on to the change before it.
      if (applied.length === 0) continue
      await work
      return applied
    }
    return []
  }

  /**
   * Applies and sends local ops, and pushes their inverse on `history`. With the `group` of the
   * last step, the inverse goes into that step, before its ops: the old inverse runs last.
   */
  #local(ops: CollabOp[], history: CollabOp[][], group?: string) {
    if (this.#seq === null)
      throw new Error('Lattice: wait for `session.ready` before you apply ops')
    const applied: CollabOp[] = []
    const inverse: CollabOp[] = []
    const work: Promise<unknown>[] = []
    // shortcut: one engine call for each op, so each inverse sees the state before its op.
    // Batch the engine calls when large local batches are common.
    for (const op of ops) {
      const fit = fits(this.doc, op)
      if (!fit) continue
      inverse.unshift(...inverseOf(this.doc, fit))
      work.push(this.#track(this.doc.apply([fit])))
      applied.push(fit)
    }
    if (applied.length === 0) return { work: Promise.resolve(), applied }
    const last = history.at(-1)
    if (group !== undefined && group === this.#group && last) {
      // shortcut: a drag of N ops keeps N inverse ops in its step. Merge the resize inverses
      // into one op when long drags make the undo submit large (COLLAB_LIMITS.maxOps).
      last.unshift(...inverse)
    } else history.push(inverse)
    this.#group = history === this.#undo ? group : undefined
    const p = { opId: `${this.#clientId}.${this.#opPrefix}.${++this.#opCount}`, ops: applied }
    this.#pending.push(p)
    this.#submit(p)
    return { work: Promise.all(work), applied }
  }

  setPresence(state: { cursor: CellRef | null; selection: RangeRef | null }): void {
    this.#me = { ...this.#me, ...state }
    this.#sendPresence()
  }

  /** Marks the cell that this user edits now, or null when the edit ends. */
  setEditing(cell: CellRef | null): void {
    this.#me = { ...this.#me, editing: cell }
    this.#sendPresence()
  }

  #sendPresence() {
    this.#send({ v: 1, type: 'presence', docId: this.#docId, ...this.#me })
  }

  /** Takes one server message. */
  receive(m: ServerMessage): void {
    if (m.docId !== this.#docId && m.docId !== '') return
    switch (m.type) {
      case 'snapshot':
        if (this.#seq !== null && m.seq < this.#seq) return
        this.#track(load(this.#shadow, m.doc))
        this.#seq = m.seq
        this.#rebuild()
        this.#ready()
        return
      case 'ops':
        return this.#ops(m)
      case 'ack':
        // A resent op that a snapshot already holds.
        if (this.#pending[0]?.opId === m.opId && this.#seq !== null && m.seq <= this.#seq) {
          this.#pending.shift()
          this.#rebuild()
        }
        return
      case 'reject': {
        const head = this.#pending[0]
        if (m.opId !== null && head?.opId === m.opId) {
          this.#pending.shift()
          this.onDrop?.(head.ops, m.reason)
          this.#rebuild()
        } else this.onError(new Error(`Lattice: the collab server rejected a message: ${m.reason}`))
        return
      }
      case 'presence': {
        // A replay after a reconnect can give the session its own message, with no clientId.
        if (!m.clientId || m.clientId === this.#clientId) return
        const { v: _v, type: _t, docId: _d, ...peer } = m
        const peers = new Map(this.#peerMap)
        peers.set(m.clientId, { ...peer, color: colorOf(m.clientId), seen: this.#now() })
        this.#setPeers(peers)
        return
      }
      case 'leave': {
        const peers = new Map(this.#peerMap)
        peers.delete(m.clientId)
        this.#setPeers(peers)
      }
    }
  }

  #ops(m: Extract<ServerMessage, { type: 'ops' }>) {
    if (this.#seq === null || m.seq <= this.#seq) return
    if (m.seq !== this.#seq + 1) {
      this.onError(new Error(`Lattice: collab seq ${m.seq} after ${this.#seq}`))
      return
    }
    this.#seq = m.seq
    this.#track(this.#shadow.apply(m.ops))
    take(this.#shadow, m.changes)
    const head = this.#pending[0]
    if (m.clientId === this.#clientId && head?.opId === m.opId) {
      this.#pending.shift()
      if (!equal(head.ops, m.ops)) {
        const kept = m.ops
        const lost = head.ops.filter(op => !kept.some(k => equal(k, op)))
        if (lost.length) this.onDrop?.(lost, 'conflict')
        this.#rebuild()
      } else if (this.#pending.length === 0) this.#settle(m.changes)
      // The shadow took the changes; the view takes them when no op waits.
      else this.#dirty = true
      return
    }
    this.#transformUndo(m.ops)
    if (this.#pending.length === 0) {
      this.#track(this.doc.apply(m.ops))
      this.#settle(m.changes)
    } else if (this.#commutes(m.ops)) {
      this.#track(this.doc.apply(this.#underPending(m.ops)))
      this.#dirty = true
    } else this.#rebuild()
    this.onRemote?.(m.ops)
  }

  /**
   * True when the server ops touch nothing that the pending ops touch. A resize commutes: a
   * pending resize of the same size comes after it on the server, so `#underPending` keeps it.
   */
  #commutes(ops: CollabOp[]): boolean {
    const pending = this.#pending.flatMap(p => p.ops)
    if (pending.some(op => STRUCTURAL.has(op.type))) return false
    const mine = new Set(pending.flatMap(cellKey))
    return ops.every(op => isResize(op) || (op.type === 'setCell' && !mine.has(cellKey(op)[0]!)))
  }

  /** The server ops without the sizes that a pending op sets again: the server applies that op later. */
  #underPending(ops: CollabOp[]): CollabOp[] {
    const mine = new Set(this.#pending.flatMap(p => p.ops.flatMap(sizeKeys)))
    if (mine.size === 0) return ops
    return ops.flatMap((op): CollabOp[] => {
      if (!isResize(op)) return [op]
      const sizes = Object.entries(op.sizes).filter(
        ([id]) => !mine.has(`${op.type} ${op.sheet} ${id}`),
      )
      return sizes.length ? [{ ...op, sizes: Object.fromEntries(sizes) }] : []
    })
  }

  /** The view now has no pending op: it must show the server values. */
  #settle(changes: CellChange[]) {
    if (this.#dirty) this.#copyComputed()
    else take(this.doc, changes)
    this.#dirty = false
    // The engine of the view writes its values later. The server values win when no op waits.
    // shortcut: a copy of all cells after each settle, O(cells). Copy only the changed cells
    // when large sheets with a local engine get slow.
    const work = [...this.#work]
    if (work.length) {
      this.#track(
        Promise.all(work).then(() => {
          if (this.#pending.length === 0) this.#copyComputed()
        }),
      )
    }
  }

  #copyComputed() {
    for (const s of this.#shadow.sheets) {
      const view = this.doc.sheets.find(x => x.id === s.id)
      for (const [row, col, c] of s.entries()) {
        if (view?.cell(row, col) && !equal(view.cell(row, col)?.computed, c.computed)) {
          view.updateCell(row, col, { computed: c.computed })
        }
      }
    }
  }

  /** Loads the shadow into the view, then applies the pending ops that still fit. */
  #rebuild() {
    this.#track(load(this.doc, toDoc(this.#shadow)))
    for (const p of this.#pending) {
      for (const op of p.ops) {
        const fit = fits(this.doc, op)
        if (fit) this.#track(this.doc.apply([fit]))
      }
    }
    this.#dirty = this.#pending.length > 0
    if (!this.#dirty) this.#settle([])
  }

  /** A later write of another user wins over the undo or redo of an earlier local write. */
  #transformUndo(ops: CollabOp[]) {
    const written = new Set(ops.flatMap(cellKey))
    if (written.size === 0) return
    const keep = (entry: CollabOp[]) =>
      entry.filter(op => op.type !== 'setCell' || !written.has(cellKey(op)[0]!))
    this.#undo = this.#undo.map(keep)
    this.#redo = this.#redo.map(keep)
  }
}
