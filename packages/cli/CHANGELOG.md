# ember-lattice

## 1.6.0

No changes in this release.

## 1.5.0

### Minor Changes

- e4411aa: The `ember-lattice` CLI copies the source of the Lattice components into your Ember app, as the
  `add` command of shadcn/ui does: `npx ember-lattice add grid`. The components are the Grid, the
  List, the Board, the Timeline and the Sheet, the grid UI of `@ember-lattice/ui`, editing, the
  charts and the column types. `list` shows them. `add` again updates a copy that you did not
  change, and `--dry-run`, `--diff` and `--view` show the changes first. The old `add <preset>`
  stub copied nothing.

## 1.4.1

No changes in this release.

## 1.4.0

No changes in this release.

## 1.3.0

No changes in this release.

## 1.2.0

### Patch Changes

- 5794e50: The homepage and the docs links are now on https://ember-workbench.dev/.

## 1.1.1

### Patch Changes

- ae3ec30: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.

## 1.1.0

No changes in this release.

## 1.0.0

### Major Changes

- 7ce4af2: Lattice 1.0: one grid for every collection in Ember. Lists, feeds, tables, boards and
  spreadsheets come from one headless engine, a port of TanStack Table. It has 80 of the 81
  AG Grid features in the parity matrix; the external filter runs after grouping. The release has the client row models, the Lattice wire protocol with servers for Node,
  Rails and Python, an IronCalc spreadsheet with live collaboration, themes, test harnesses, Jig
  stories and Marquetry catalog entries.
