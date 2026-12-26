# @ember-lattice/data-ag-grid

## 1.6.1

### Patch Changes

- abcd76a: `toAgGridRequest` with no allow-list takes the filter type of a range from its values, and the filter type of a column of numbers from its first condition that has a value. Before, `between` on numbers and a column of numbers that started with `blank` got the type `text`.

  `fromLoadSuccess` takes the longest value column that a pivot field ends with. Before, `west_base_salary` could give the value `salary` and the key `west_base`.

- Updated dependencies [85d1422]
- Updated dependencies [5beb728]
- Updated dependencies [ae8a88a]
  - @ember-lattice/data@1.6.1
  - @ember-lattice/protocol@1.6.1

## 1.6.0

### Patch Changes

- @ember-lattice/data@1.6.0
  - @ember-lattice/protocol@1.6.0

## 1.5.0

### Patch Changes

- @ember-lattice/data@1.5.0
  - @ember-lattice/protocol@1.5.0

## 1.4.1

### Patch Changes

- @ember-lattice/data@1.4.1
  - @ember-lattice/protocol@1.4.1

## 1.4.0

### Patch Changes

- @ember-lattice/data@1.4.0
  - @ember-lattice/protocol@1.4.0

## 1.3.0

### Patch Changes

- @ember-lattice/data@1.3.0
  - @ember-lattice/protocol@1.3.0

## 1.2.0

### Patch Changes

- 5794e50: The homepage and the docs links are now on https://ember-workbench.dev/.
- Updated dependencies [5794e50]
  - @ember-lattice/data@1.2.0
  - @ember-lattice/protocol@1.2.0

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [ae3ec30]
  - @ember-lattice/data@1.1.1
  - @ember-lattice/protocol@1.1.1

## 1.1.0

### Patch Changes

- Updated dependencies [f931851]
  - @ember-lattice/data@1.1.0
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
  - @ember-lattice/data@1.0.0
  - @ember-lattice/protocol@1.0.0
