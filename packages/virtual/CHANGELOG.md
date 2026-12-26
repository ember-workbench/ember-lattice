# @ember-lattice/virtual

## 1.6.1

### Patch Changes

- 4877cef: - Scaled scroll: Space and Shift+Space on the scroll element move by one page. Before, the browser moved the scroll position by one page of the sizer, so a very long list skipped many rows.
  - Scaled scroll: a key with Ctrl, Alt or Meta stays with the browser.
  - Scaled scroll: at the start and at the end of the list, the wheel scrolls the page around the list.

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

### Minor Changes

- ab999fe: The `Virtualizer` marks a scroll of the user (ADR 0030). `isUserScrolling` is true from a scroll
  event that the virtualizer did not cause until the scroll ends. The new option
  `onUserScrollChange` gets a call when it changes, and does not call `onChange`.
  `hasScrollCommand` is true while a `scrollToIndex` or a `scrollToOffset` has not landed.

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
