# Lattice: research

Date: 2026-12-01. This file holds the findings for [`prd/2026-12-01-lattice-plan/index.html`](https://ember-workbench.dev/lattice/docs/prd/2026-12-01-lattice-plan/index.html).

Labels: **[C]** means confirmed in a primary source (the URL or path is given). **[U]** means
not confirmed. "Inference" means a conclusion, not a fact from a source.

---

## 1. What the bench has now

### 1.1 Joinery (`/Users/joegaudet/dev/sy-joinery`, npm `@ember-joinery/*`)

- `@ember-joinery/data-table` 1.0.0 (`packages/data-table`, about 1k lines) wraps
  `@tanstack/table-core` 9.3.1. It has `createTable(() => opts)`, `tableState()`, `FlexRender`,
  `emberReactivity()` (`src/-private/reactivity.ts`) and `DataTableHarness`. [C]
- It has no virtualization, no infinite or server row model, no cell editing, no 2-D keyboard
  navigation, no persisted state and no pivot. [C]
- Primitives that Lattice can use (`packages/primitives/src/index.ts`) [C]:
  - `RovingFocus` (1-D only, with RTL). Lattice must add 2-D grid navigation.
  - `focus-scope`, `keys.gts`, `typeahead.ts`, `dismiss.ts`, `layer.ts`, `portal`, `anchor/`
    (CSS anchor positioning with a fallback).
  - `popover`, `dropdown-menu`, `context-menu`, `menubar`, `select`, `combobox`, `command`,
    `checkbox`, `tooltip`, `dialog`.
  - `resizable/` and `slider`: pointer-capture drag code for column resize.
  - `scroll-area/`, `on-resize.ts`, `resize-observer.ts`.
  - `store.ts`, `controllable-state.ts`, `qp.ts` (URL query params), `i18n.ts`, `id.ts`.
  - `incremental-each.gts` renders in idle batches of 50. It is not virtualization.
- Joinery has no virtual list and no drag-and-drop or sortable primitive. [C]
- Theming: shadcn oklch CSS variables, 7 base-colour themes, 8 visual styles, `.jn-*` classes in
  a `joinery` cascade layer. [C] `packages/ember/src/themes/`, `packages/ember/src/styles/`
- Joinery is not on npm yet. Marquetry uses a git-link workaround (`scripts/joinery-link.mjs`). [C]

### 1.2 Formwright (`/Users/joegaudet/dev/sy-formwright`, npm `@ember-formwright/*`)

- `ControlSignature<V, Extra>` (`controls/signature.ts`) is a typed value and `onChange`
  contract. Cell editors can use it. [C]
- `Form @inline` and the `callout` mode do click-to-edit in place or in a popover, with save,
  rollback and dirty state (`components/form.gts:74`, `field.gts:314`). [C]
- `ModelAdapter` for POJO, ember-changeset and WarpDrive. `runValidator` takes a Standard Schema
  or a function. [C]

### 1.3 Switchyard (`/Users/joegaudet/dev/switchyard`, npm `@switchyard-ts/*`)

- Statecharts as decorated classes: `Machine`, `@transition`, `@invoke`, `region`, `history`,
  `after`, guards, `waitFor`. States are real-enums. [C]
- Ember: `machine(owner, instance)`, `machineResource`, `SwitchyardAnnouncer` (live region). [C]
- `@switchyard-ts/ember-concurrency` cancels tasks when a state exits. [C]

### 1.4 Other tools

| Tool       | Use in Lattice                                                                                                          | Source                                |
| ---------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| harnessed  | Test harnesses for grid, list, board and sheet. Core has no table harness and no drag or scroll helpers.                | [C] `/Users/joegaudet/dev/harnessed`  |
| real-enums | Enum columns: `values` gives sort order and filter options; labels and icons for cells.                                 | [C] `/Users/joegaudet/dev/real-enums` |
| Millwork   | Codecs for typed columns. Codecs have `equals`, but no compare and no format. Lattice needs a column-type layer on top. | [C] `/Users/joegaudet/dev/millwork`   |
| Marquetry  | Has a `DataTable` catalog entry (`packages/joinery/src/add-ons/data-table/catalog.ts`). Lattice needs its own entry.    | [C]                                   |
| Jig        | Stories, msw, mirage and WarpDrive mocks per story. Ember 6+, Embroider and Vite only.                                  | [C] `/Users/joegaudet/dev/jig`        |
| Benchdog   | A feature-flag library, not a benchmark tool. No use for perf work.                                                     | [C]                                   |

### 1.5 Repo template

- UI libraries (Joinery, Formwright, Marquetry) use npm scope `@ember-<name>/*`, pnpm 10, v2
  addons with `@embroider/addon-dev`, `.gts` and Glint, TypeScript ~6.0, QUnit through
  `test-app` (Vite 8), a Kolay `docs-app` with tested examples, `examples/*`, changesets and
  `oss-release`. [C]
- Ember floor: `ember-source >= 6.12.0`. CI also runs 6.12 LTS. Development is on ~7.3. [C]
- Benchdog has `ruby/` and `python/` folders in its monorepo. This is the model for the Lattice
  server packages. [C] `/Users/joegaudet/dev/benchdog`
- `/Users/joegaudet/dev/setup-*.sh` scripts make the npm org, the repo, Pages at
  `joegaudet.com/<name>/`, the Release App and the card on the site. [C]

---

## 2. TanStack (the source of the port)

### 2.1 Table

- `@tanstack/table-core` 9.3.1 (2026-10-12). v9.0.0 stable came out 2026-08-04. [C] npm
- An official `@tanstack/ember-table` 9.3.2 (2026-11-14) exists. Lattice does not use it
  (decision 9). [C] https://github.com/TanStack/table/tree/main/packages/ember-table
- v9 has 17 stock features as tree-shakeable plugins: cellSelection, cellSpanning,
  columnFaceting, columnFiltering, columnGrouping, columnOrdering, columnPinning,
  columnResizing, columnSizing, columnVisibility, globalFiltering, rowAggregation,
  rowExpanding, rowPagination, rowPinning, rowSelection, rowSorting. [C]
  https://unpkg.com/@tanstack/table-core@9.3.1/dist/
- State: one atom for each state slice (`@tanstack/store` ^0.11). Three ownership modes:
  internal atom, controlled `state` plus `on<Slice>Change`, and external atom. [C]
- Memo: `tableMemo({ feature, fnName, memoDeps, fn })`. `getMemoOptions` from v8 is gone. [C]
- `experimental-worker-plugin` moves filter, sort and group into a Web Worker. [C]
- The adapter contract is `TableReactivityBindings`: `createReadonlyAtom`, `createWritableAtom`,
  `schedule`, `batch`, `untrack`. The Ember adapter puts `@tracked` and `@cached` behind it, and
  reads are pull-based. [C]
- The license is MIT. A port must keep the copyright notice. [C]

### 2.2 Virtual

- `@tanstack/virtual-core` 3.19.16 (2026-11-30). [C]
- Options: `estimateSize`, `measureElement` (ResizeObserver), `horizontal`, `lanes` (masonry),
  `gap`, `overscan`, `scrollMargin`, `rangeExtractor` (for pinned rows and columns), `isRtl`,
  `getItemKey`. [C] https://tanstack.com/virtual/latest/docs/api/virtualizer
- There is no Ember adapter. MIT license. [C]

### 2.3 DB and Query

- `@tanstack/db` 1.0.0-rc.1.6: collections with `on-demand` sync and predicate push-down, live
  queries with incremental updates. It is a release candidate. No Ember adapter. [C]
- Inference: an on-demand collection is the TanStack idea closest to a server row model. Lattice
  can copy the predicate push-down idea in its `DataSource` interface.

---

## 3. Ember platform

- `ember-source` latest is 7.4.2 (2026-12-01). LTS is 6.12.1. [C]
- `tracked(initialValue)` as a standalone value is new in 7.4. It is not in 6.12. Lattice needs
  its own `Atom` class on `@tracked` for 6.12, and can switch to `tracked()` when the floor
  moves. [C] `ember-source@7.4.2/types/stable/@glimmer/validator/lib/tracked-value.d.ts`
- `@ember/reactive/collections` gives `trackedArray`, `trackedMap` and more in 7.x. [C]
- `createCache` and `getValue` from `@glimmer/tracking/primitives/cache` are available. [C]
- TC39 Signals are still Stage 1. No evidence that Ember runs on `signal-polyfill`. [C]/[U]
- WarpDrive 5.9.1: `RequestManager`, `ReactiveDocument`. Pagination APIs
  (`getPaginationLinks`, `<Paginate />`) are experimental. Put them behind a Lattice adapter. [C]
  https://warp-drive.io/llms.txt

### 3.1 Other Ember grids

| Package                                                       | State                 | Note                                                                                             |
| ------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------ |
| `@universal-ember/table` 4.1.1 (was ember-headless-table)     | Active, small         | Plugins for resize, reorder, visibility, sort, selection, sticky. No filter, group or pivot. [C] |
| `ember-table` (Addepar) 6.0.0-beta                            | Active repo, v1 addon | Not headless, not Vite-native. [C]                                                               |
| `@html-next/vertical-collection` 6.0.0                        | Active                | Vertical only. [C]                                                                               |
| `ember-models-table`, `ember-light-table`, `ember-collection` | Low activity or stale | [C]                                                                                              |

Inference: no Ember grid gives virtualization in two directions, server row models, editing and
a spreadsheet. The gap is real.

---

## 4. AG Grid (the parity target)

AG Grid 36.3.0 (2026-11-04). Community has 83 modules. Enterprise adds 59. [C] npm tarballs

### 4.1 Feature list

**C** is Community. **E** is Enterprise. Lattice gives all of them under MIT (decision 2).

| Area                  | Features                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Columns               | defs and data types (C), auto-generated columns (C), header groups (C), resize, auto-size, flex (C), move (C), pin (C), cell and row spanning (C), aligned grids (C), header edit (E), column menu (E), side bar and tool panels (E), calculated columns (E)                                                                                                                                                                           |
| Row models            | client (C), infinite (C), server-side with lazy groups, server group, pivot, tree, transactions, grand total (E), viewport (E)                                                                                                                                                                                                                                                                                                         |
| Data                  | sort and multi-sort (C), text, number, date, BigInt, custom filters (C), floating, external and quick filters (C), set, multi and group filters (E), advanced filter builder (E), row grouping and sticky groups (E), aggregation and "show values as" (E), pivot (E), tree data (E), master/detail (E), full-width rows (C), row pinning (C), row drag (C), auto row height (C), pagination (C), find (E), notes (E), row numbers (E) |
| Selection and editing | row selection (C), cell range selection and fill handle (E), built-in editors (C), rich select (E), full-row and popup edit, validation (C), undo/redo (C), batch edit (E), clipboard (E), formulas (E)                                                                                                                                                                                                                                |
| Output and UI         | CSV (C), Excel (E), PDF (E), integrated charts (E), sparklines (E), status bar, context menu, toolbar (E), AI toolkit (E), tooltips, overlays, skeleton cells (C), keyboard, ARIA, touch (C), RTL (C), locale (C), grid state API (C)                                                                                                                                                                                                  |
| Theming               | Quartz, Alpine, Balham, Material, built from parameters with dark mode and high contrast (C)                                                                                                                                                                                                                                                                                                                                           |
| Performance           | row and column virtualization, `rowBuffer` 10, change detection, value cache, animation frames, async transactions (C)                                                                                                                                                                                                                                                                                                                 |

Sources: https://www.ag-grid.com/javascript-data-grid/modules/,
https://www.ag-grid.com/javascript-data-grid/row-models/,
https://www.ag-grid.com/javascript-data-grid/grid-state/ [C]

### 4.2 Formulas in AG Grid

- Formulas came in v35 (E). They do not work with server-side, infinite or viewport row models,
  or with grouping, tree data or pivot. [C] https://www.ag-grid.com/javascript-data-grid/formulas.md
- References are stored by ID: `REF(COLUMN("price"),ROW(1))`. A1 is only for editing. References
  stay valid when rows and columns move. [C] Lattice copies this design.
- Inference: AG Grid has no model for a server-backed spreadsheet. Lattice must design it.

### 4.3 Server-side row model request

```ts
IServerSideGetRowsRequest {
  startRow; endRow;                       // endRow is exclusive
  rowGroupCols: ColumnVO[]; valueCols: ColumnVO[]; pivotCols: ColumnVO[];
  pivotMode: boolean; groupKeys: string[];
  filterModel: FilterModel | AdvancedFilterModel | null;
  sortModel: { colId, sort: 'asc' | 'desc' }[];
}
LoadSuccessParams { rowData; rowCount?; groupLevelInfo?; pivotResultFields?; grandTotalData? }
```

[C] https://github.com/ag-grid/ag-grid/blob/latest/packages/ag-grid-community/src/interfaces/iServerSideDatasource.ts

- The filter model has two grammars: column filters and the advanced filter tree. The exact
  JSON shapes are [U].
- Backend steps: allow-list every column and aggregate, then `level = groupKeys.length`. If
  `level < rowGroupCols.length` the request is for group rows, else for leaf rows. Pivot uses
  `SUM(x) FILTER (WHERE p = 'v')`. Inference from the request shape.

### 4.4 Query standards

| Standard                                     | Fit                                                                              |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| OData v4 Data Aggregation (CS04, 2025-11-18) | Closest to a server row model: `$filter`, `$orderby`, `$apply=groupby(...)`. [C] |
| JSON:API                                     | Reserves `filter` and `page` only. No grouping. [C]                              |
| GraphQL Relay connections                    | Cursor paging for infinite lists. No random access, no grouping. [U]             |

---

## 5. Spreadsheet

### 5.1 Formula engines

| Engine                     | License                    | Note                                                                                                                         |
| -------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| IronCalc 0.9.1             | MIT or Apache-2.0          | Rust with WASM, Node and Python bindings, xlsx read and write. "Very early stages". [C] https://github.com/ironcalc/IronCalc |
| HyperFormula 3.5.0         | GPL-3.0-only or commercial | Full engine. Runs in Node. GPL conflicts with all-MIT. [C]                                                                   |
| formula.js 4.6.1           | MIT                        | Functions only. No parser, no dependency graph. [C]                                                                          |
| fast-formula-parser 1.0.19 | MIT                        | Parser and evaluator. No dependency graph. [C]                                                                               |

- Google Sheets runs one Java engine on the server and as WasmGC in the browser, and checks
  that all builds give the same outputs. [C] https://web.dev/case-studies/google-sheets-wasmgc
- Inference: run the same engine on the client and on the server. IronCalc makes this possible.
- IronCalc has no Ruby binding [U]. The Rails gem needs one (rb-sys and magnus), or it calls a
  Node or Rust sidecar. See spike S6 in the plan.

### 5.2 Server-authoritative examples

- Grist: a Node server and a Python data engine compute formulas. Each document is a SQLite
  file. Formulas run in a sandbox. Apache-2.0. [C] https://github.com/gristlabs/grist-core
- Quadratic: Rust and WASM in a core worker, WebGL render worker. [U]

### 5.3 Collaboration

- Yjs 13.6.33 and Automerge 3.5.0 are MIT CRDTs. [C]
- Inference: a server-ordered op log is simpler for a sheet, because formulas need one recalc
  order. Use a CRDT only for offline or peer-to-peer edits.

### 5.4 XLSX

| Library           | License           | Note                                                                                    |
| ----------------- | ----------------- | --------------------------------------------------------------------------------------- |
| SheetJS CE 0.20.3 | Apache-2.0        | Install from `cdn.sheetjs.com`. npm `xlsx` is stuck at 0.18.5. Styles need Pro [U]. [C] |
| ExcelJS 4.4.0     | MIT               | Last release 2023-10-19. Maintenance risk. [C]                                          |
| IronCalc          | MIT or Apache-2.0 | Reads and writes xlsx with formulas. [C]                                                |

---

## 6. Browser limits (inference, check in spike S3)

- Browsers cap the height of one element: about 33.5M px in Chrome and about 17.9M px in
  Firefox [U]. At 32 px a row, 1M rows is 32M px. Lattice needs scaled scroll (map a virtual
  offset to a smaller real scroll range) above the cap.
- `aria-rowcount` and `aria-rowindex` let a screen reader know the true size of a virtual grid.

---

## 7. UX references

| Product         | Pattern to copy                                                                                   | Source                                                                                                                                   |
| --------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Notion          | Many views on one database. Filters are personal until "Save for everyone". AND/OR groups 3 deep. | [C] https://www.notion.com/help/views-filters-and-sorts                                                                                  |
| Airtable        | Collaborative, personal and locked views. Row-height presets. Summary bar.                        | [C] https://support.airtable.com/docs/getting-started-with-airtable-views                                                                |
| Linear          | Save a view with `Alt+V`. Share a view by URL. Keyboard-first selection.                          | [C] https://linear.app/docs/custom-views                                                                                                 |
| GitHub Projects | Drag an item to another group to change its field. Slice panel. Sums in group headers.            | [C] https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/customizing-the-table-layout |

---

## 8. Names

Checked 2026-12-01:

| Name                                   | Registry            | Result                                             |
| -------------------------------------- | ------------------- | -------------------------------------------------- |
| `@ember-lattice/core`, `ember-lattice` | npm                 | free (404)                                         |
| `lattice-grid`                         | npm, RubyGems, PyPI | free (404)                                         |
| `lattice`                              | RubyGems, PyPI      | taken                                              |
| npm org `ember-lattice`                | npmjs.com           | not checked: the site blocks automated reads (403) |
