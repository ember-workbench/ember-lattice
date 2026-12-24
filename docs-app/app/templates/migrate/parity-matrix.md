# Parity Matrix

This matrix compares the features of AG Grid 36.3.0 with Lattice. **C** is AG Grid Community.
**E** is AG Grid Enterprise. Lattice gives all of them under the MIT license, when they are done.

- **done**: the feature works, and the test in the "Test" column covers it. The paths are in the
  Lattice repository.
- **partial**: a part works. The note tells which part is not done.
- **planned**: not done yet.

## Totals

| Status  | Features |
| ------- | -------- |
| done    | 80       |
| partial | 1        |
| planned | 0        |
| all     | 81       |

One AG Grid feature is not in the matrix: the AI toolkit (E). Marquetry covers it, so it is not
applicable to Lattice.

## Columns

| AG Grid feature              | Lattice | Test                                                   | Note                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------- | ------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Column defs (C)              | done    | `packages/core/tests/unit/core/columns`                | —                                                                                                                                                                                                                                                                                                                                               |
| Column data types (C)        | done    | `test-app/tests/grid/hooks-test.gts`                   | Twelve types and `bigintType` on Millwork codecs and real-enums (`packages/column-types/tests/column-types.test.ts`). The grid shows `type.format(value, @locale)`. The filters panel (`test-app/tests/ui/typed-filters-test.gts`) and the editors (`test-app/tests/editing/typed-editor-test.gts`) take their defaults from `meta.columnType`. |
| Auto-generated columns (C)   | done    | `test-app/tests/grid/column-sizing-test.gts`           | A table with no columns gets one for each key of the first rows. `autoColumns(rows, { types })`.                                                                                                                                                                                                                                                |
| Header groups (C)            | done    | `test-app/tests/grid/headers-test.gts`                 | —                                                                                                                                                                                                                                                                                                                                               |
| Resize (C)                   | done    | `test-app/tests/grid/resize-test.gts`                  | Pointer and keyboard.                                                                                                                                                                                                                                                                                                                           |
| Auto-size (C)                | done    | `test-app/tests/grid/column-sizing-test.gts`           | Double-click the separator, or `GridStateHandle.autoSizeColumns()`. The rendered rows count.                                                                                                                                                                                                                                                    |
| Flex widths (C)              | done    | `test-app/tests/grid/column-sizing-test.gts`           | `flex` on a column def. The grid sets the widths again when its width or its `@table` changes.                                                                                                                                                                                                                                                  |
| Move (C)                     | done    | `test-app/tests/grid/reorder-test.gts`                 | Drag a header.                                                                                                                                                                                                                                                                                                                                  |
| Pin (C)                      | done    | `test-app/tests/grid/columns-test.gts`                 | Start and end, LTR and RTL.                                                                                                                                                                                                                                                                                                                     |
| Cell and row spanning (C)    | done    | `test-app/tests/grid/cell-spanning-test.gts`           | Row and column spans in the body.                                                                                                                                                                                                                                                                                                               |
| Aligned grids (C)            | done    | `test-app/tests/grid/aligned-filter-notes-test.gts`    | `@aligned` with `LatticeGrid.alignment()`: scroll, sizes, order and visibility.                                                                                                                                                                                                                                                                 |
| Header edit (E)              | done    | `test-app/tests/ui/header-edit-test.gts`               | `EditableHeader` as the `@headerLabel` of a column: the input replaces the label.                                                                                                                                                                                                                                                               |
| Column menu (E)              | done    | `test-app/tests/ui/column-menu-test.gts`               | —                                                                                                                                                                                                                                                                                                                                               |
| Side bar and tool panels (E) | done    | `test-app/tests/ui/columns-panel-test.gts`             | Columns panel with Row groups, Values and Column labels zones (Alt+ArrowUp and Alt+ArrowDown move a zone chip); filters panel.                                                                                                                                                                                                                  |
| Calculated columns (E)       | done    | `packages/core/tests/unit/features/calculated-columns` | An `expression` on a column def. No `eval`. Errors are values.                                                                                                                                                                                                                                                                                  |

## Row models

| AG Grid feature                                         | Lattice | Test                                       | Note                                                                               |
| ------------------------------------------------------- | ------- | ------------------------------------------ | ---------------------------------------------------------------------------------- |
| Client (C)                                              | done    | `test-app/tests/grid/render-test.gts`      | —                                                                                  |
| Infinite (C)                                            | done    | `test-app/tests/data/infinite-test.gts`    | Also a cursor model for keyset paging.                                             |
| Server-side: lazy groups, transactions, grand total (E) | done    | `test-app/tests/data/server-test.gts`      | —                                                                                  |
| Server-side tree data (E)                               | done    | `test-app/tests/data/server-tree-test.gts` | Parent-id and materialized-path tables (ADR 0022). Node, Rails and Python servers. |
| Viewport (E)                                            | done    | `test-app/tests/data/viewport-test.gts`    | 1,000 updates a second, no dropped frames (ADR 0010).                              |

## Data

| AG Grid feature                   | Lattice | Test                                                 | Note                                                                                                                                                                                                                          |
| --------------------------------- | ------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sort and multi-sort (C)           | done    | `test-app/tests/grid/sorting-test.gts`               | —                                                                                                                                                                                                                             |
| Text, number and date filters (C) | done    | `test-app/tests/ui/filters-test.gts`                 | —                                                                                                                                                                                                                             |
| BigInt filter (C)                 | done    | `test-app/tests/ui/typed-filters-test.gts`           | The `bigint` filter UI: number ops, integer text only, an exact compare. Engine: `packages/core/tests/unit/fns/bigintFns.test.ts`; type: `bigintType`.                                                                        |
| Custom filters (C)                | done    | `packages/core/tests/unit/features/column-filtering` | A filter function by name, as in TanStack.                                                                                                                                                                                    |
| Floating filters (C)              | done    | `test-app/tests/ui/grid-wiring-test.gts`             | —                                                                                                                                                                                                                             |
| External filter (C)               | partial | `test-app/tests/grid/aligned-filter-notes-test.gts`  | `@externalFilter`: a function of a row. It runs after the engine groups the rows, so group rows still count the rows that it removes. AG Grid filters before it groups.                                                       |
| Quick filter (C)                  | done    | `test-app/tests/ui/quick-filter-test.gts`            | —                                                                                                                                                                                                                             |
| Set and multi filters (E)         | done    | `test-app/tests/ui/filters-test.gts`                 | —                                                                                                                                                                                                                             |
| Group filter (E)                  | done    | `test-app/tests/ui/group-filter-test.gts`            | `GroupFilter` shows the filter of a source column. `groupKeysFilter` writes the group key paths to `filterFn_groupKeys` (`packages/core/tests/unit/fns/groupFilter.test.ts`). The UI is the source column filter, not a tree. |
| Advanced filter builder (E)       | done    | `test-app/tests/ui/advanced-filter-test.gts`         | —                                                                                                                                                                                                                             |
| Row grouping (E)                  | done    | `test-app/tests/grid/row-grouping-test.gts`          | Client groups and server groups (`test-app/tests/data/server-test.gts`).                                                                                                                                                      |
| Sticky group rows (E)             | done    | `test-app/tests/grid/row-grouping-test.gts`          | Client rows.                                                                                                                                                                                                                  |
| Aggregation (E)                   | done    | `test-app/tests/data/server-test.gts`                | Group sums and the grand total.                                                                                                                                                                                               |
| "Show values as" (E)              | done    | `test-app/tests/ui/columns-panel-test.gts`           | A "Show as" select on each Values chip writes `showAs`. Engine: `packages/core/tests/implementation/features/column-pivoting`.                                                                                                |
| Pivot (E)                         | done    | `test-app/tests/ui/pivot-grid-test.gts`              | The columns panel writes the pivot state; `pivotView(table)` shows the client pivot result in the grid. Group rows use the Values zone aggregates.                                                                            |
| Tree data (E)                     | done    | `test-app/tests/grid/row-grouping-test.gts`          | Sub rows of the engine.                                                                                                                                                                                                       |
| Master/detail (E)                 | done    | `test-app/tests/grid/row-detail-test.gts`            | Any component, also a nested grid.                                                                                                                                                                                            |
| Full-width rows (C)               | done    | `test-app/tests/grid/row-detail-test.gts`            | —                                                                                                                                                                                                                             |
| Row pinning (C)                   | done    | `test-app/tests/grid/row-pinning-test.gts`           | —                                                                                                                                                                                                                             |
| Row drag (C)                      | done    | `test-app/tests/grid/row-drag-test.gts`              | Pointer, Alt+arrows, and drag between grids.                                                                                                                                                                                  |
| Auto row height (C)               | done    | `test-app/tests/grid/row-detail-test.gts`            | `@rowHeight="auto"`.                                                                                                                                                                                                          |
| Pagination (C)                    | done    | `packages/core/tests/unit/features/row-pagination`   | —                                                                                                                                                                                                                             |
| Find (E)                          | done    | `test-app/tests/ui/grid-wiring-test.gts`             | —                                                                                                                                                                                                                             |
| Notes (E)                         | done    | `test-app/tests/grid/aligned-filter-notes-test.gts`  | `@notes`: a mark on the cell, and a note outside `role=grid` on hover or focus.                                                                                                                                               |
| Row numbers (E)                   | done    | `test-app/tests/grid/row-numbers-test.gts`           | —                                                                                                                                                                                                                             |

## Selection and editing

| AG Grid feature             | Lattice | Test                                             | Note                                                                                                                 |
| --------------------------- | ------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Row selection (C)           | done    | `test-app/tests/grid/selection-test.gts`         | —                                                                                                                    |
| Cell range selection (E)    | done    | `test-app/tests/editing/range-test.gts`          | —                                                                                                                    |
| Fill handle (E)             | done    | `test-app/tests/editing/clipboard-fill-test.gts` | —                                                                                                                    |
| Built-in editors (C)        | done    | `test-app/tests/editing/cell-edit-test.gts`      | Text, number, date, select and checkbox.                                                                             |
| Rich select (E)             | done    | `test-app/tests/editing/rich-select-test.gts`    | —                                                                                                                    |
| Full-row and popup edit (C) | done    | `test-app/tests/editing/row-popup-edit-test.gts` | —                                                                                                                    |
| Single click edit (C)       | done    | `test-app/tests/editing/edit-trigger-test.gts`   | `@editTrigger` on the grid or on a column: `singleClick`, `doubleClick` or `none`. `@stopEditingWhenCellsLoseFocus`. |
| Custom cell editors (C)     | done    | `test-app/tests/editing/custom-editors-test.gts` | A component as `editor`: Joinery combobox, chips, rating and calendar.                                               |
| Custom cell renderers (C)   | done    | `test-app/tests/editing/custom-editors-test.gts` | A component as `cell`: it shows the optimistic value.                                                                |
| Validation (C)              | done    | `test-app/tests/editing/cell-edit-test.gts`      | Standard Schema.                                                                                                     |
| Undo and redo (C)           | done    | `test-app/tests/editing/batch-undo-test.gts`     | —                                                                                                                    |
| Batch edit (E)              | done    | `test-app/tests/editing/batch-undo-test.gts`     | —                                                                                                                    |
| Clipboard (E)               | done    | `test-app/tests/editing/clipboard-fill-test.gts` | —                                                                                                                    |
| Formulas (E)                | done    | `test-app/tests/sheet/lattice-sheet-test.gts`    | The Sheet (M10, ADR 0017) on IronCalc: formula bar with function help, fill, frozen panes, merges, collaboration.    |

## Output and UI

| AG Grid feature                   | Lattice | Test                                                 | Note                                                                                |
| --------------------------------- | ------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------- |
| CSV (C)                           | done    | `packages/export/tests/csv.test.ts`                  | —                                                                                   |
| Excel (E)                         | done    | `packages/export/tests/xlsx.test.ts`                 | Through IronCalc.                                                                   |
| PDF (E)                           | done    | `packages/export/tests/pdf.test.ts`                  | —                                                                                   |
| Integrated charts (E)             | done    | `test-app/tests/charts/range-chart-test.gts`         | `LatticeChart` of the rows; `RangeChart` of a selected range from the context menu. |
| Sparklines (E)                    | done    | `test-app/tests/charts/sparkline-test.gts`           | —                                                                                   |
| Status bar (E)                    | done    | `test-app/tests/ui/chrome-test.gts`                  | —                                                                                   |
| Context menu (E)                  | done    | `test-app/tests/ui/context-menu-test.gts`            | —                                                                                   |
| Toolbar (E)                       | done    | `test-app/tests/ui/chrome-test.gts`                  | —                                                                                   |
| Tooltips (C)                      | done    | `test-app/tests/grid/overlay-tooltip-touch-test.gts` | —                                                                                   |
| Overlays: loading and no rows (C) | done    | `test-app/tests/grid/overlay-tooltip-touch-test.gts` | —                                                                                   |
| Skeleton cells (C)                | done    | `test-app/tests/data/infinite-test.gts`              | —                                                                                   |
| Keyboard (C)                      | done    | `test-app/tests/grid/keyboard-test.gts`              | —                                                                                   |
| ARIA (C)                          | done    | `test-app/tests/grid/render-test.gts`                | An axe audit ends every test.                                                       |
| Touch (C)                         | done    | `test-app/tests/grid/overlay-tooltip-touch-test.gts` | Scroll, tap and long press. Touch drag on the board.                                |
| RTL (C)                           | done    | `test-app/tests/grid/columns-test.gts`               | —                                                                                   |
| Locale (C)                        | done    | `test-app/tests/grid/locale-test.gts`                | ADR 0024; also `locale-test.gts` in `ui`, `list`, `board` and `sheet`               |
| Grid state API (C)                | done    | `test-app/tests/state/persist-test.gts`              | —                                                                                   |

## Theming

| AG Grid feature                         | Lattice | Test                                          | Note                           |
| --------------------------------------- | ------- | --------------------------------------------- | ------------------------------ |
| Themes, dark mode and high contrast (C) | done    | `packages/theme/tests-browser/theme.test.mjs` | The Joinery themes and styles. |

## Performance

| AG Grid feature                      | Lattice | Test                                                      | Note                                                                    |
| ------------------------------------ | ------- | --------------------------------------------------------- | ----------------------------------------------------------------------- |
| Row and column virtualization (C)    | done    | `test-app/tests/grid/render-test.gts`                     | —                                                                       |
| Row buffer (C)                       | done    | `test-app/tests/grid/recycling-test.gts`                  | `@overscan`.                                                            |
| Change detection and value cache (C) | done    | `packages/core/tests/implementation/features/value-cache` | One tag for each row, and a value cache for each row object (ADR 0019). |
| Async transactions (C)               | done    | `packages/data/tests/batch.test.ts`                       | `applyTransactionAsync`.                                                |

## How the matrix stays true

The plan (section 13) asks for one row for each AG Grid module. It also asks for a link to the
test and the guide page of each row. CI must fail when a row says "done" and has no test. That
check does not exist yet.
