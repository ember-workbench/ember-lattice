# @ember-lattice/charts

## 1.7.0

### Patch Changes

- 3f160fc: `LatticeChart`: a series of a column with an ID that is not a CSS name, such as `Net sales` or `cost.total`, has its color. Before, its shapes were black.
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [b75fea5]
- Updated dependencies [a4d65fa]
- Updated dependencies [7b7c2ab]
  - @ember-lattice/core@1.7.0
  - @ember-lattice/ember@1.7.0

## 1.6.0

### Patch Changes

- Updated dependencies [4ac7beb]
  - @ember-lattice/ember@1.6.0
  - @ember-lattice/core@1.6.0

## 1.5.0

### Patch Changes

- @ember-lattice/core@1.5.0
  - @ember-lattice/ember@1.5.0

## 1.4.1

### Patch Changes

- @ember-lattice/core@1.4.1
  - @ember-lattice/ember@1.4.1

## 1.4.0

### Patch Changes

- Updated dependencies [9e2eb2b]
- Updated dependencies [d12b5da]
  - @ember-lattice/ember@1.4.0
  - @ember-lattice/core@1.4.0

## 1.3.0

### Patch Changes

- @ember-lattice/core@1.3.0
  - @ember-lattice/ember@1.3.0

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

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [ae3ec30]
  - @ember-lattice/core@1.1.1
  - @ember-lattice/ember@1.1.1

## 1.1.0

### Minor Changes

- f931851: `LatticeChart` has a template form (ADR 0028, FR-11). The block declares the chart:
  `<c.Category @column>` gives the column of the x-axis labels, and each
  `<c.Series @column @label @color>` gives one series, in template order. `@label` sets the series
  name, and `@color` sets its color. The declarations render no element. `@columns` and
  `@category` stay for the engine form. A chart with `@columns` and `<c.Series>`, or with
  `@category` and `<c.Category>`, fails.

  `ChartHarness.seriesColors()` reads the computed color of each series: the fill of a bar or an
  area, and the stroke of a line.

  `LatticeChart` takes `@data`: plain rows, in place of `@table`. Each declared column reads the
  key of its ID. `<c.Category>` takes `@label`.

### Patch Changes

- Updated dependencies [f931851]
- Updated dependencies [f931851]
- Updated dependencies [f931851]
  - @ember-lattice/ember@1.1.0
  - @ember-lattice/core@1.1.0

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
