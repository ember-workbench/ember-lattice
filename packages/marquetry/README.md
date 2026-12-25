# @ember-lattice/marquetry

The [Marquetry](https://ember-workbench.dev/ember-marquetry/) catalog entry for Lattice. A model
streams a spec, and Marquetry renders it as a Lattice grid.

Part of [Lattice](https://ember-workbench.dev/lattice/).

## Use

Merge the catalog and the registry into your own:

```ts
import { mergeCatalogs } from '@ember-marquetry/core'
import { mergeRegistries } from '@ember-marquetry/ember'
import { catalog, registry } from '@ember-marquetry/joinery'
import { latticeCatalog, latticeRegistry } from '@ember-lattice/marquetry'

export const appCatalog = mergeCatalogs(catalog, latticeCatalog)
export const appRegistry = mergeRegistries(registry, latticeRegistry)
```

## The entries

| Entry          | From                             | Props                                                            |
| -------------- | -------------------------------- | ---------------------------------------------------------------- |
| `LatticeGrid`  | `@ember-lattice/marquetry`       | `label`, `columns`, `rows`, `rowKey`, `density`, `height`        |
| `LatticeList`  | `@ember-lattice/marquetry`       | `label`, `items`, `selection` (bind it), `multiselect`, `height` |
| `LatticeBoard` | `@ember-lattice/marquetry`       | `label`, `lanes`, `cards` (bind it)                              |
| `LatticeSheet` | `@ember-lattice/marquetry/sheet` | `label`, `sheets` (cells by A1 ref), `height`                    |

- The grid keeps one table. When the model streams more rows, the sort stays.
- The list is a `listbox`. It emits `selectionChange`.
- A move on the board writes `cards` and emits `move` with `{ id, toLane, toIndex, fromLane }`.
- The sheet keeps the edits of the user until other `sheets` load. New `sheets` replace the sheet:
  its edits, the text in an open editor and the undo steps go. When the new `sheets` do not load, or
  when the spec has the sheets on the page again, the sheet stays.
- The component calls `dispose` on the engine of a sheet that leaves the page.
- The sheet needs a formula engine from the app, and the optional peers `@ember-lattice/sheet`,
  `@ember-lattice/formula` and `@ember-lattice/editing`:

```ts
import { createWorkerEngine } from '@ember-lattice/formula-ironcalc'
import { createLatticeSheetRegistry, latticeSheetCatalog } from '@ember-lattice/marquetry/sheet'

export const sheetRegistry = createLatticeSheetRegistry({
  engine: () => createWorkerEngine(new Worker(new URL('./engine-worker.js', import.meta.url))),
})
```

The design is in `docs/adr/0021-marquetry-catalog/index.html`.
