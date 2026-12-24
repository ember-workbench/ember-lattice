# @ember-lattice/sheet

## 1.6.0

### Patch Changes

- Updated dependencies [4ac7beb]
  - @ember-lattice/ember@1.6.0
  - @ember-lattice/core@1.6.0
  - @ember-lattice/formula@1.6.0

## 1.5.0

### Patch Changes

- @ember-lattice/core@1.5.0
  - @ember-lattice/ember@1.5.0
  - @ember-lattice/formula@1.5.0

## 1.4.1

### Patch Changes

- @ember-lattice/core@1.4.1
  - @ember-lattice/ember@1.4.1
  - @ember-lattice/formula@1.4.1

## 1.4.0

### Minor Changes

- 9e2eb2b: Add live, collaborative column resize to the sheet (ADR 0035).

  - `@ember-lattice/sheet`: the `resizeCols` and `resizeRows` ops, `Sheet.colSizes` and `Sheet.rowSizes`, the optional `colSizes` and `rowSizes` of the sheet data of a `WorkbookDoc`, and `SIZE_LIMITS`, `fitSize` and `applySizes`. `LatticeSheet` has a separator on each column header. A drag sends a `resizeCols` op about 10 times each second and one final op. `SheetCollab.apply` gets an optional second argument `{ group }`.
  - `@ember-lattice/collab`: the wire ops, and `CollabSession.apply(ops, { group })`: applies in a row with the same group are one undo step.
  - `@ember-lattice/server`: the collab server accepts, clamps and stores the two ops.
  - `@ember-lattice/ember`: `LatticeGrid` gets `@onColumnResize(columnId, size, phase)`.
  - `@ember-lattice/test-support`: `HeaderCellHarness.resizeTo`, `SheetHarness.resizeColumn` and `SheetHarness.columnWidth`.

- d12b5da: Add live, collaborative row resize to the sheet (ADR 0035).

  - `@ember-lattice/ember`: `LatticeGrid` gets `@rowSizes` (fixed heights by row ID) and `@onRowResize(rowId, size, phase)`. The row number cell gets a horizontal separator: a drag, the arrow keys, and a double click (the default height). Pinned rows, row spans and the scroll range use the row heights.
  - `@ember-lattice/sheet`: `LatticeSheet` sends `resizeRows` ops during a row drag, as for columns. The engine watch uses the row heights.
  - `@ember-lattice/core`: the locale text `grid.resizeRow`.
  - `@ember-lattice/theme`: the style of the row separator.
  - `@ember-lattice/test-support`: `SheetHarness.resizeRow`, `rowHeight` and `cellHeight`.

### Patch Changes

- Updated dependencies [9e2eb2b]
- Updated dependencies [d12b5da]
  - @ember-lattice/ember@1.4.0
  - @ember-lattice/core@1.4.0
  - @ember-lattice/formula@1.4.0

## 1.3.0

### Patch Changes

- @ember-lattice/core@1.3.0
  - @ember-lattice/ember@1.3.0
  - @ember-lattice/formula@1.3.0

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
  - @ember-lattice/formula@1.2.0

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [ae3ec30]
  - @ember-lattice/core@1.1.1
  - @ember-lattice/ember@1.1.1
  - @ember-lattice/formula@1.1.1

## 1.1.0

### Patch Changes

- Updated dependencies [f931851]
- Updated dependencies [f931851]
- Updated dependencies [f931851]
  - @ember-lattice/ember@1.1.0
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
  - @ember-lattice/ember@1.0.0
  - @ember-lattice/formula@1.0.0
