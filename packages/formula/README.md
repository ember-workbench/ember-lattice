# @ember-lattice/formula

The Lattice formula seam. No framework.

- The `FormulaEngine` interface, the `SheetOp` ops and the `CellChange` type.
- A1 and R1C1 parsing for the formula editor: refs, ranges, `$` flags, whole columns and rows,
  cross-sheet refs (`Sheet2!A1`, `'My Sheet'!A1`) and names (`formulaNames`).
- The stored ID form of a formula. Refs stay valid when rows and columns move.
- A shared conformance suite that each engine adapter runs.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## The stored form

A formula stores each ref by the row, column and sheet ID:

| A1                 | Stored               |
| ------------------ | -------------------- |
| `B2`               | `{{c2,r2}}`          |
| `$B$2`             | `{{$c2,$r2}}`        |
| `'My Sheet'!A1:B2` | `{{s2!c1,r1:c2,r2}}` |
| `B:C`              | `{{c2,:c3,}}`        |
| `$2:3`             | `{{,$r2:,r3}}`       |

```ts
import { createRefContext, toA1, toStored } from '@ember-lattice/formula'

const ctx = createRefContext({ sheets: [{ id: 's1', name: 'Sheet1', rows, cols }] })
const stored = toStored('=SUM(A1:A9)', 's1', ctx) // '=SUM({{c1,r1:c1,r9}})'
toA1(stored, 's1', createRefContext(nextDoc)) // the A1 text after rows move
```

- Make a new `RefContext` after the row or column order changes.
- Call `shrinkDeleted` before a delete, so that a range end moves inward as in Excel.
- See `docs/adr/0015-sheet-model/index.html` for the full rules.

## Conformance

`runConformance(createEngine)` runs `CONFORMANCE_CASES` on new engines and gives the failures.

## Tests

Build first, so that other packages can import this one from `dist`:

```sh
volta run --node 24.11.1 npx tsc --build packages/formula && (cd packages/formula && npx tsup)
volta run --node 24.11.1 npx vitest run packages/formula
```
