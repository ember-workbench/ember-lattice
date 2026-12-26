# @ember-lattice/formula

## 1.6.1

### Patch Changes

- 06bc715: - A formula can use a sheet name or a defined name with letters that are not ASCII, with no quotes: `=Umsätze!A1`, `=Straße1`. Before, the scanner read a part of the name as a ref, and the stored formula had `#REF!` in it.
  - A delete moves the ends of a range that goes from the bottom to the top (`C4:A1`), as for `A1:C4`. Before, the range became `#REF!`. The Ruby collab server does the same.

## 1.6.0

No changes in this release.

## 1.5.0

No changes in this release.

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
