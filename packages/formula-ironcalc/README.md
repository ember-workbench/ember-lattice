# @ember-lattice/formula-ironcalc

A Lattice `FormulaEngine` on IronCalc 0.9.1 (WASM), for a browser worker and for Node.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Use

In the worker:

```ts
import { createIronCalcEngine, serveEngine } from '@ember-lattice/formula-ironcalc'

serveEngine(self, () => createIronCalcEngine())
```

On the page:

```ts
import { createWorkerEngine } from '@ember-lattice/formula-ironcalc'

const engine = createWorkerEngine(new Worker(new URL('./engine-worker.js', import.meta.url)))
await engine.load(doc)
await engine.watch([{ sheet: 's1', rows: visibleRows, cols: visibleCols }])
const changes = await engine.apply([
  { type: 'setCell', sheet: 's1', row: 'r1', col: 'c1', value: 4 },
])
engine.dispose()
```

- `dispose` ends the worker. The calls in flight and each later call reject. Only a `watch` does
  not reject then: it gives no changes.
- In Node, give the `.wasm` bytes: `createIronCalcEngine({ wasm: readFileSync(path) })`.
- IronCalc gives no list of changed cells. The engine reads the watched cells again after each
  recalc. Without `watch`, it reads all cells with content. For large sheets, watch the
  viewport, and call `watch` again when the viewport moves.

## Limits

- Numbers come back with 15 significant digits.
- Each edit recalculates the full workbook. Each `evaluate` call costs one recalc.
- See `docs/adr/0015-sheet-model/index.html` for the sheet gate numbers and the IronCalc bugs.

## Tests

Build `formula` and this package first. The worker test loads `dist`.

```sh
volta run --node 24.11.1 npx tsc --build packages/formula packages/formula-ironcalc
(cd packages/formula && npx tsup) && (cd packages/formula-ironcalc && npx tsup)
volta run --node 24.11.1 npx vitest run packages/formula-ironcalc
volta run --node 24.11.1 node packages/formula-ironcalc/tests/sheet-gate.ts
```
