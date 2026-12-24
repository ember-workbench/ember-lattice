// A server and clients on a fake network. Each link has a FIFO queue in each direction, as a
// WebSocket has. The test chooses when each message arrives.
import { Workbook } from '@ember-lattice/sheet'
import type { FormulaEngine } from '@ember-lattice/formula'
import { CollabSession } from '../src/index.ts'
import type { ServerMessage as ClientSideServerMessage } from '../src/index.ts'
import { createDocServer, createMemoryStore } from '../../server/src/index.ts'
import type { CollabDoc, Connection, ServerMessage } from '../../server/src/index.ts'
import { newEngine } from '../../formula-ironcalc/tests/load.ts'

/** An engine that computes nothing: the client then shows the server values only. */
export const nullEngine = (): FormulaEngine => ({
  load: async () => {},
  apply: async () => [],
  evaluate: async () => null,
  functions: () => [],
})

export interface Link {
  session: CollabSession
  book: Workbook
  up: unknown[]
  down: string[]
  conn: Connection | undefined
  online: boolean
}

export async function createNet(doc: CollabDoc, engine = newEngine) {
  const server = createDocServer({ store: createMemoryStore(), engine, snapshotEvery: 20 })
  await server.create('d1', doc)
  const links: Link[] = []

  function connect(link: Link) {
    link.online = true
    link.conn = server.connect((m: ServerMessage) => {
      // The two copies of the wire types must agree.
      const typed: ClientSideServerMessage = m
      link.down.push(JSON.stringify(typed))
    })
    link.session.open()
  }

  return {
    server,
    links,
    async client(
      clientId: string,
      {
        engine = nullEngine(),
        ...options
      }: { name?: string; now?: () => number; engine?: FormulaEngine } = {},
    ) {
      const book = new Workbook(engine)
      const session = new CollabSession({
        doc: book,
        docId: 'd1',
        clientId,
        // `link` exists before the first send: the session sends only after `open`.
        transport: { send: m => link.online && link.up.push(JSON.parse(JSON.stringify(m))) },
        ...options,
      })
      const link: Link = { session, book, up: [], down: [], conn: undefined, online: false }
      links.push(link)
      connect(link)
      return link
    },
    /** Sends the next message of one direction of one link. Gives false when the queue is empty. */
    async step(link: Link, dir: 'up' | 'down'): Promise<boolean> {
      if (dir === 'up') {
        const m = link.up.shift()
        if (m === undefined) return false
        await link.conn!.receive(m)
      } else {
        const m = link.down.shift()
        if (m === undefined) return false
        link.session.receive(JSON.parse(m))
      }
      return true
    },
    /** Sends every message until no queue has one. */
    async flush() {
      for (let busy = true; busy;) {
        busy = false
        for (const link of links) {
          while (await this.step(link, 'up')) busy = true
          while (await this.step(link, 'down')) busy = true
        }
      }
      await Promise.all(links.map(l => l.session.settled()))
    },
    /** Cuts the link: the messages on the way are lost. */
    disconnect(link: Link) {
      link.online = false
      link.up.length = 0
      link.down.length = 0
      link.conn?.close()
      link.session.close()
    },
    connect,
  }
}

/** The state to compare, by IDs: order, merges, panes, raw values, formulas, notes and computed values. */
export function stateOf(book: Workbook | CollabDoc) {
  const sheets = book instanceof Workbook ? book.sheets : book.sheets
  return sheets.map(s => {
    const cells: Record<string, unknown> = {}
    const list =
      book instanceof Workbook
        ? [...(s as Workbook['sheets'][number]).entries()].map(([row, col, c]) => ({
            row,
            col,
            ...c,
          }))
        : (s as CollabDoc['sheets'][number]).cells
    for (const c of list) {
      const empty = c.value === undefined && c.formula === undefined && c.note === undefined
      if (empty) continue
      cells[`${c.row}/${c.col}`] = {
        value: c.value ?? null,
        formula: c.formula ?? null,
        computed: c.computed ?? null,
        note: c.note ?? null,
      }
    }
    const merges = (s.merges ?? []).map(
      m => `${m.start.row},${m.start.col}:${m.end.row},${m.end.col}`,
    )
    const frozen = s.frozen ?? { rows: 0, cols: 0 }
    return {
      id: s.id,
      name: s.name,
      rows: s.rows,
      cols: s.cols,
      merges: merges.sort(),
      frozen: `${frozen.rows},${frozen.cols}`,
      colSizes: { ...s.colSizes },
      rowSizes: { ...s.rowSizes },
      cells,
    }
  })
}
