// Spike S7: 10 random clients with random ops, random delivery order and lost links. After
// all messages arrive, every client and the server hold the same doc: the same row and
// column order, merges, panes, raw values, formulas (by ID), notes and computed values.
import fc from 'fast-check'
import { expect, it } from 'vitest'
import type { CollabDoc, CollabOp } from '../../server/src/index.ts'
import { createNet, stateOf } from './harness.ts'
import { newEngine } from '../../formula-ironcalc/tests/load.ts'
import type { Link } from './harness.ts'

const CLIENTS = 10

const start = (): CollabDoc => ({
  sheets: [
    {
      id: 's1',
      name: 'Sheet1',
      rows: ['r1', 'r2', 'r3', 'r4', 'r5'],
      cols: ['c1', 'c2', 'c3'],
      cells: [
        { row: 'r1', col: 'c1', value: 1 },
        { row: 'r2', col: 'c1', value: 2 },
        { row: 'r5', col: 'c1', formula: '=SUM({{c1,r1:c1,r4}})' },
      ],
    },
  ],
})

const action = fc.record({
  kind: fc.nat(99),
  client: fc.nat(CLIENTS - 1),
  x: fc.nat(10_000),
  y: fc.nat(10_000),
  z: fc.nat(10_000),
})

let fresh = 0

/** A random op for the view of one client, with targets from that view. */
function randomOp(link: Link, x: number, y: number, z: number): CollabOp | undefined {
  const sheet = link.book.sheet('s1')
  const rows = sheet.rows
  const cols = sheet.cols
  const row = rows[y % rows.length]!
  const col = cols[z % cols.length]!
  const other = rows[(y + 1 + (z % 3)) % rows.length]!
  const [lo, hi] = rows.indexOf(row) <= rows.indexOf(other) ? [row, other] : [other, row]
  const id = () => String(++fresh)
  switch (x % 13) {
    case 0:
    case 1:
      return { type: 'setCell', sheet: 's1', row, col, value: z % 50 }
    case 2:
      return {
        type: 'setCell',
        sheet: 's1',
        row,
        col,
        formula: `=SUM({{${col},${lo}:${col},${hi}}})`,
      }
    case 3:
      return { type: 'setCell', sheet: 's1', row, col, formula: `={{${cols[0]},${other}}}*2` }
    case 4:
      return { type: 'insertRows', sheet: 's1', ids: [`n${id()}`], before: z % 4 ? row : null }
    case 5:
      return rows.length > 2 ? { type: 'deleteRows', sheet: 's1', ids: [row] } : undefined
    case 6:
      return z % 2
        ? { type: 'insertCols', sheet: 's1', ids: [`k${id()}`], before: col }
        : cols.length > 1
          ? { type: 'deleteCols', sheet: 's1', ids: [col] }
          : undefined
    case 7: {
      const right = cols[Math.min(cols.indexOf(col) + 1, cols.length - 1)]!
      return {
        type: 'merge',
        range: { sheet: 's1', start: { row: lo, col }, end: { row: hi, col: right } },
      }
    }
    case 8:
      return { type: 'setNote', sheet: 's1', row, col, note: z % 3 ? `n${z % 7}` : null }
    case 9:
      return { type: 'freeze', sheet: 's1', rows: y % 3, cols: z % 2 }
    case 10:
      return {
        type: 'resizeCols',
        sheet: 's1',
        sizes: { [col]: z % 4 ? 10 + (z % 300) + 0.5 : null },
      }
    case 11:
      return { type: 'resizeRows', sheet: 's1', sizes: { [row]: y % 4 ? (y % 500) - 20.5 : null } }
    default: {
      const merge = sheet.merges[z % Math.max(sheet.merges.length, 1)]
      return merge ? { type: 'unmerge', range: { sheet: 's1', ...merge } } : undefined
    }
  }
}

it(
  'converges: 10 random clients, random ops, delays, reorder and reconnects',
  { timeout: 120_000 },
  async () => {
    let checked = 0
    await fc.assert(
      fc.asyncProperty(fc.array(action, { minLength: 20, maxLength: 400 }), async actions => {
        const net = await createNet(start())
        // Two clients run IronCalc for the display, as an app does; the others show server values.
        for (let i = 0; i < CLIENTS; i++) {
          await net.client(`u${i}`, i < 2 ? { engine: await newEngine() } : {})
        }
        await net.flush()
        for (const { kind, client, x, y, z } of actions) {
          const link = net.links[client]!
          if (kind < 45) {
            const op = randomOp(link, x, y, z)
            if (op) void link.session.apply(y % 5 ? [op] : [op, randomOp(link, z, x, y) ?? op])
          } else if (kind < 92) {
            // One message arrives on one link: each client has its own random delay.
            await net.step(link, x % 2 ? 'up' : 'down')
          } else if (kind < 96) {
            if (link.online) net.disconnect(link)
          } else if (!link.online) net.connect(link)
        }
        for (const link of net.links) if (!link.online) net.connect(link)
        await net.flush()
        const server = stateOf((await net.server.snapshot('d1')).doc)
        for (const link of net.links) {
          expect(link.session.pending).toBe(0)
          expect(stateOf(link.book)).toEqual(server)
        }
        // The server values agree with a fresh recalc of the final doc.
        const replay = await createNet((await net.server.snapshot('d1')).doc)
        expect(stateOf((await replay.server.snapshot('d1')).doc)).toEqual(server)
        checked++
      }),
      { numRuns: 100 },
    )
    expect(checked).toBe(100)
  },
)
