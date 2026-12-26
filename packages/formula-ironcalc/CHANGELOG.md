# @ember-lattice/formula-ironcalc

## 1.6.1

### Patch Changes

- a44aaee: - A delete of rows or columns works after a row, a column or a sheet with a range formula was deleted. Before, `apply` could fail with `no cell at row`.
  - A delete moves the end of a range also when a row and a column have the same ID.
  - `NaN` and `Infinity` in a cell give `#NUM!`. Before, `NaN` threw a `TypeError`.
  - `createIronCalcEngine` fetches the WASM file again after a load that failed.
  - `serveEngine` gives the error of an engine that cannot start to each call. Before, a Node worker ended, and the calls never settled.
  - A doc loads after a delete of the row, the column or the sheet of a named range. Before, `load` failed, and the doc could not open again.
- 85d1422: - A doc loads when IronCalc refuses one of its names, for example `=Data!$A$2`, or a ref with a space before it whose row is gone. A formula with the name gives `#NAME?`. Before, `load` failed, and the doc could not open again.
- 79a05a1: `createWorkerEngine` gives an engine with `dispose`: it ends the `Worker` or closes the `MessagePort`, and rejects the calls in flight and each later call. Only a `watch` does not reject then: it gives no changes. Before, the engine had no `dispose`, so a worker stayed in memory.
- Updated dependencies [06bc715]
  - @ember-lattice/formula@1.6.1

## 1.6.0

### Patch Changes

- @ember-lattice/formula@1.6.0

## 1.5.0

### Patch Changes

- @ember-lattice/formula@1.5.0

## 1.4.1

### Patch Changes

- @ember-lattice/formula@1.4.1

## 1.4.0

### Patch Changes

- @ember-lattice/formula@1.4.0

## 1.3.0

### Patch Changes

- @ember-lattice/formula@1.3.0

## 1.2.0

### Patch Changes

- 5794e50: The homepage and the docs links are now on https://ember-workbench.dev/.
- Updated dependencies [5794e50]
  - @ember-lattice/formula@1.2.0

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [ae3ec30]
  - @ember-lattice/formula@1.1.1

## 1.1.0

### Patch Changes

- @ember-lattice/formula@1.1.0

## 1.0.0

### Major Changes

- 7ce4af2: Lattice 1.0: one grid for every collection in Ember. Lists, feeds, tables, boards and
  spreadsheets come from one headless engine, a port of TanStack Table. It has 80 of the 81
  AG Grid features in the parity matrix; the external filter runs after grouping. The release has the client row models, the Lattice wire protocol with servers for Node,
  Rails and Python, an IronCalc spreadsheet with live collaboration, themes, test harnesses, Jig
  stories and Marquetry catalog entries.

### Patch Changes

- Updated dependencies [7ce4af2]
  - @ember-lattice/formula@1.0.0
