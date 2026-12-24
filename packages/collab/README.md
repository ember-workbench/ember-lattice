# @ember-lattice/collab

Live collaboration for Lattice sheets: an op log client with rebase, presence, cursors,
selections, soft locks and undo. The server part is in `@ember-lattice/server`
(`createDocServer`). The design is in [ADR 0016](https://ember-workbench.dev/lattice/docs/adr/0016-collaboration/index.html).

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## How it works

- The server holds the truth. It gives each submit a sequence number (`seq`), applies each op
  that still fits the doc, recalculates with the engine, and sends the applied ops and the
  changed values to every client.
- The client applies each local op to the `Workbook` at once, and sends it.
- The client keeps a shadow model with only the server state. When a server op conflicts with
  a local op that waits, the view loads the shadow again and applies the waiting ops on top.
- Every op names rows, columns and sheets by ID. Thus, only two conflicts remain:
  - Two writes to one cell: the last write in server order wins.
  - An edit to a deleted row or column: the server drops it, and `onDrop` tells the user.

## Server

```ts
import { WebSocketServer } from 'ws'
import { attachSocket, createDocServer, createMemoryStore } from '@ember-lattice/server'
import { createIronCalcEngine } from '@ember-lattice/formula-ironcalc'

const server = createDocServer({
  store: createMemoryStore(),
  engine: () => createIronCalcEngine({ wasm }),
  snapshotEvery: 100,
})
await server.create('budget', doc)

const wss = new WebSocketServer({ port: 8080, maxPayload: 1_000_000 })
wss.on('connection', socket => attachSocket(server, socket))
```

Authenticate each socket before you attach it. The server trusts the client ID of the
`join` message. Each message goes through `parseClientMessage` first: it never throws, it
rejects unknown keys, and it limits the counts and the lengths (`COLLAB_LIMITS`).

## Client

```ts
import { CollabSession } from '@ember-lattice/collab'

const session = new CollabSession({
  doc: workbook,
  docId: 'budget',
  clientId: crypto.randomUUID(),
  name: 'Ann',
  transport: { send: message => socket.send(JSON.stringify(message)) },
  onDrop: ops => notify(`${ops.length} edits were lost: another user deleted the row`),
  onPresence: peers => (this.peers = peers),
})
socket.onopen = () => session.open()
socket.onclose = () => session.close()
socket.onmessage = event => session.receive(JSON.parse(event.data))
await session.ready

await session.apply([{ type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 2 }])
```

- Call `open()` after each connect. The session sends `join` with the last `seq`, and sends the
  waiting ops again. The server applies a resent op one time only.
- Without the `seq` option, the session loads a snapshot from the server into the `Workbook`.
  If the app loaded the `Workbook` itself, give the `seq` of that doc.
- The ops are `CollabOp`: the `SheetOp` of the engine, `setNote` and `freeze`. The engine does
  not see `setNote` and `freeze`. Conditional formats and data validation are local only.
- `onRemote(ops)` tells the view about the ops of another user, after they are in the
  `Workbook`. The Sheet surface uses it to refresh an open cell editor.

## Presence and soft locks

- `setPresence({ cursor, selection })` sends the cursor cell and the selection range.
- `setEditing(cell)` marks the cell that the user edits now. Use `setEditing(null)` at the end.
- `peers` gives the other users, each with a color, a name, a cursor, a selection and the cell
  in edit mode. `lockAt(sheet, row, col)` gives the user who edits that cell.
- Presence is not stored. A peer without a message for `presenceTimeout` (30 s) goes away. The
  session sends its presence again each half timeout.

## Undo

`undo()` undoes the last local change, and `redo()` applies the last undone change again. A
later write of another user to the same cell stays: the undo and the redo skip that cell. A new
local change clears the redo list. Each gives the applied ops. In this part, undo has no inverse
for a row, column or sheet delete.

## Tests

- `pnpm vitest run packages/collab` runs the session tests and the convergence test.
- The convergence test (fast-check) runs 10 clients with random ops, random delivery order and
  lost links. After all messages arrive, each client and the server must hold the same rows,
  columns, merges, frozen panes, values, formulas, notes and computed values.
