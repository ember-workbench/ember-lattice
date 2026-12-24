# Collab Sheet

A shared budget. Open this page in a second window of the same browser. Put the two windows
side by side. Edit a cell in one window. The other window shows the new value, the
formulas computed again, and your cursor with your name.
Drag the edge of a column header: the other window shows the new width while you drag.

The sheet loads IronCalc, about 2 MB of WebAssembly, the first time. The server runs in your
browser: there is no hosted server (ADR 0025).

<Example @name="demos-collab-sheet" @title="Open it in two windows" @fullWidth={{true}} />

## How it works

Each window has a `Workbook` with IronCalc in a worker, and a `CollabSession` from
`@ember-lattice/collab`. The sheet surface sends your edits and your cursor through the
session.

```ts
session = new CollabSession({
  doc: this.book,
  transport: this.link,
  docId: 'budget',
  clientId: crypto.randomUUID(),
  name: this.name,
})
```

The server is the real `createDocServer` of `@ember-lattice/server`, with IronCalc as its
engine. It orders the edits, computes the formulas and sends the changes and the cursors to
every window. It runs in a SharedWorker, so every window of the guide shares it. An excerpt of
`docs-app/workers/collab-hub.ts`:

```ts
const server = createDocServer({ store: createMemoryStore(), engine: createIronCalcEngine })
scope.addEventListener('connect', event => {
  const port = (event as MessageEvent).ports[0]!
  const receive = hub.connect(message => port.postMessage(message))
  port.addEventListener('message', e => void receive(e.data))
  port.start()
})
```

Some browsers, for example Chrome on Android, have no SharedWorker. Then one window gets a Web
Lock and runs the server in a worker. The other windows talk to it on a BroadcastChannel. When
that window closes, the next window gets the lock. The new window starts the server again from
its copy of the doc.

In production, a WebSocket connects each session to the server. `attachSocket` of
`@ember-lattice/server` makes that connection. Read [Sheet](/surfaces/sheet.md).
