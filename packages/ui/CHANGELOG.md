# @ember-lattice/ui

## 1.7.0

### Patch Changes

- 4ac1726: - The condition filter and the floating filter show that the app removed or changed the filter. The floating filter keeps `>= ` while the user changes the number.
  - The multi filter and the advanced filter builder show the filter of the table when they open again. Before, they were empty, and the next change dropped the filter that was there.
  - The set filter works on a column of `Date` values with no column type, and an invalid date is a blank. Before, an invalid date made the filter throw.
  - The find bar stays on a match when new rows have fewer matches.
  - A column with no accessor or with `enableColumnFilter: false` has no floating filter, no "Filter…" menu item and no filter in the side bar.
  - `groupKeysFilter` makes the paths again when the grouping changes.
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [a4d65fa]
- Updated dependencies [7b7c2ab]
  - @ember-lattice/core@1.7.0
  - @ember-lattice/ember@1.7.0
  - @ember-lattice/protocol@1.7.0

## 1.6.0

### Patch Changes

- Updated dependencies [4ac7beb]
  - @ember-lattice/ember@1.6.0
  - @ember-lattice/core@1.6.0
  - @ember-lattice/protocol@1.6.0

## 1.5.0

### Patch Changes

- @ember-lattice/core@1.5.0
  - @ember-lattice/ember@1.5.0
  - @ember-lattice/protocol@1.5.0

## 1.4.1

### Patch Changes

- @ember-lattice/core@1.4.1
  - @ember-lattice/ember@1.4.1
  - @ember-lattice/protocol@1.4.1

## 1.4.0

### Patch Changes

- Updated dependencies [9e2eb2b]
- Updated dependencies [d12b5da]
  - @ember-lattice/ember@1.4.0
  - @ember-lattice/core@1.4.0
  - @ember-lattice/protocol@1.4.0

## 1.3.0

### Patch Changes

- @ember-lattice/core@1.3.0
  - @ember-lattice/ember@1.3.0
  - @ember-lattice/protocol@1.3.0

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
  - @ember-lattice/protocol@1.2.0

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [ae3ec30]
  - @ember-lattice/core@1.1.1
  - @ember-lattice/ember@1.1.1
  - @ember-lattice/protocol@1.1.1

## 1.1.0

### Minor Changes

- f931851: Configure a grid in its template (ADR 0028). `LatticeGrid` takes the rows as `@data` and makes the
  table from the declarations in its block: `g.Column`, `g.ColumnGroup`, `g.SelectionColumn` and
  `g.RowNumberColumn`. A column takes `<:cell>`, `<:header>`, `<:headerEnd>` and `<:editor>` blocks.
  The grid also takes `@features`, `@initialState`, `@state`, `@onStateChange` and `@tableOptions`.

  - `<:toolbar>`, `<:statusBar>` and `<:sideBar>` get the table and the grid root.
  - `@rowModel` takes a function that makes the model from the table of the grid:
    `ServerRowModel.forGrid({ source })`. The pivot columns of the server row model go after the
    declared columns.
  - `persistGridState` takes the `@stateHost` handle and waits for the table of the grid.
  - The chrome blocks and the `@stateHost` handle give the table as `GridEngineTable`, the engine
    table type. The components of `@ember-lattice/ui` and `persistGridState` take it.
  - `GridRowModel<T>` has the row type, and `forGrid` of each row model keeps the row type of its
    source. The grid gets its row type from `@rowModel`, as it does from `@data`.
  - The grid disconnects a row model that it made from a `@rowModel` function: when the grid goes,
    or when a new function replaces the model.
  - `g.SelectionColumn` and `g.RowNumberColumn` take `@pinned` and `@hidden`.
  - The editing args (`@editor`, `@editable`, `@schema`, `@parse`, `@options`) and the filter arg
    (`@filter`) are args of `g.Column`.

  `@table` and `constructTable` stay. Nothing is removed or deprecated.

### Patch Changes

- Updated dependencies [f931851]
- Updated dependencies [f931851]
- Updated dependencies [f931851]
  - @ember-lattice/ember@1.1.0
  - @ember-lattice/core@1.1.0
  - @ember-lattice/protocol@1.1.0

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
  - @ember-lattice/protocol@1.0.0
