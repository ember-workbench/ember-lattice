# @ember-lattice/data

## 1.7.0

### Patch Changes

- 85d1422: - The server row model loads the rows of an open group again when all its rows went and then came back while the row of the group was out of view. Before, the open group had no rows until the user closed and opened it.
- 5beb728: `refresh()` during a load is not lost. When the rows change while a block of `InfiniteRowModel` or `ServerRowModel` loads, the block shows the answer, and then loads again if it is in view. Before, the model showed the old rows until the next refresh. An answer from before the change does not replace a newer row count, and it does not move or remove an open group. A block that was already loading, or that loaded after the change, does not load a second time when its group moves to a different block.
- ae8a88a: - The server row models send the filters of `@ember-lattice/ui` to the server: a set filter with "(Blanks)", "does not contain", a multi filter, the quick filter and the advanced filter. Before, `toRowsRequest` dropped each filter value that was not one leaf, and the server gave all the rows.
  - The infinite and the server row model ask for the row count again after rows come or go, also when the first block is out of view. Before, rows that a push added at the end could stay out of reach.
  - The server row model drops an expanded group that the server does not have after a reload. When the group comes back, its rows load again.
  - `applyTransaction` takes more than 100,000 new rows.
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [7b7c2ab]
  - @ember-lattice/core@1.7.0
  - @ember-lattice/protocol@1.7.0

## 1.6.0

### Patch Changes

- @ember-lattice/core@1.6.0
  - @ember-lattice/protocol@1.6.0

## 1.5.0

### Patch Changes

- @ember-lattice/core@1.5.0
  - @ember-lattice/protocol@1.5.0

## 1.4.1

### Patch Changes

- @ember-lattice/core@1.4.1
  - @ember-lattice/protocol@1.4.1

## 1.4.0

### Patch Changes

- Updated dependencies [d12b5da]
  - @ember-lattice/core@1.4.0
  - @ember-lattice/protocol@1.4.0

## 1.3.0

### Patch Changes

- @ember-lattice/core@1.3.0
  - @ember-lattice/protocol@1.3.0

## 1.2.0

### Patch Changes

- 5794e50: The homepage and the docs links are now on https://ember-workbench.dev/.
- Updated dependencies [b4f44dd]
- Updated dependencies [5794e50]
- Updated dependencies [50820d3]
  - @ember-lattice/core@1.2.0
  - @ember-lattice/protocol@1.2.0

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [ae3ec30]
  - @ember-lattice/core@1.1.1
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
  - @ember-lattice/protocol@1.0.0
