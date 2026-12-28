# @ember-lattice/marquetry

## 1.7.0

### Patch Changes

- 79a05a1: - `LatticeSheet` shows the new cells when the `sheets` of the spec change, for example while a model streams them. Before, the first sheets stayed on the page. New `sheets` replace the sheet, so the edits of the user in it go, and also the text in an open editor and the undo steps. The edits stay when a different part of the spec or the state changes, when the new `sheets` do not load, and when the spec has the sheets on the page again.
  - A slow load of old sheets does not replace newer ones. The component calls `dispose` on the engine of each sheet that leaves the page. The engine of `createWorkerEngine` ends its worker then.
  - `LatticeSheet` reports an engine that cannot load, or an `engine` function that throws, with the `report` of Marquetry. Before, the error was an unhandled rejection.
  - `LatticeList` with a `selection` that is not bound follows the spec until the user selects an item.
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [5705433]
- Updated dependencies [a4d65fa]
- Updated dependencies [06bc715]
- Updated dependencies [0fd2070]
- Updated dependencies [85d1422]
- Updated dependencies [7b7c2ab]
  - @ember-lattice/core@1.7.0
  - @ember-lattice/editing@1.7.0
  - @ember-lattice/ember@1.7.0
  - @ember-lattice/formula@1.7.0
  - @ember-lattice/sheet@1.7.0

## 1.6.0

### Patch Changes

- Updated dependencies [4ac7beb]
  - @ember-lattice/ember@1.6.0
  - @ember-lattice/editing@1.6.0
  - @ember-lattice/sheet@1.6.0
  - @ember-lattice/core@1.6.0
  - @ember-lattice/formula@1.6.0

## 1.5.0

### Patch Changes

- @ember-lattice/core@1.5.0
  - @ember-lattice/editing@1.5.0
  - @ember-lattice/ember@1.5.0
  - @ember-lattice/formula@1.5.0
  - @ember-lattice/sheet@1.5.0

## 1.4.1

### Patch Changes

- @ember-lattice/core@1.4.1
  - @ember-lattice/editing@1.4.1
  - @ember-lattice/ember@1.4.1
  - @ember-lattice/formula@1.4.1
  - @ember-lattice/sheet@1.4.1

## 1.4.0

### Patch Changes

- Updated dependencies [9e2eb2b]
- Updated dependencies [d12b5da]
  - @ember-lattice/sheet@1.4.0
  - @ember-lattice/ember@1.4.0
  - @ember-lattice/core@1.4.0
  - @ember-lattice/editing@1.4.0
  - @ember-lattice/formula@1.4.0

## 1.3.0

### Patch Changes

- @ember-lattice/core@1.3.0
  - @ember-lattice/editing@1.3.0
  - @ember-lattice/ember@1.3.0
  - @ember-lattice/formula@1.3.0
  - @ember-lattice/sheet@1.3.0

## 1.2.0

### Patch Changes

- 5794e50: The homepage and the docs links are now on https://ember-workbench.dev/.
- Updated dependencies [b4f44dd]
- Updated dependencies [5794e50]
- Updated dependencies [ab999fe]
- Updated dependencies [ab999fe]
- Updated dependencies [50820d3]
  - @ember-lattice/ember@1.2.0
  - @ember-lattice/core@1.2.0
  - @ember-lattice/editing@1.2.0
  - @ember-lattice/formula@1.2.0
  - @ember-lattice/sheet@1.2.0

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [ae3ec30]
  - @ember-lattice/core@1.1.1
  - @ember-lattice/editing@1.1.1
  - @ember-lattice/ember@1.1.1
  - @ember-lattice/formula@1.1.1
  - @ember-lattice/sheet@1.1.1

## 1.1.0

### Patch Changes

- Updated dependencies [f931851]
- Updated dependencies [f931851]
- Updated dependencies [f931851]
  - @ember-lattice/ember@1.1.0
  - @ember-lattice/editing@1.1.0
  - @ember-lattice/sheet@1.1.0
  - @ember-lattice/core@1.1.0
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
  - @ember-lattice/core@1.0.0
  - @ember-lattice/editing@1.0.0
  - @ember-lattice/ember@1.0.0
  - @ember-lattice/formula@1.0.0
  - @ember-lattice/sheet@1.0.0
