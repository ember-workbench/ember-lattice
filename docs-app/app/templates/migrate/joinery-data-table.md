# Migrate from Joinery Data Table

`@ember-joinery/data-table` and Lattice both use the API of TanStack Table v9: `tableFeatures`,
row models, column defs and state. Lattice has its own port of the engine, so the words stay the
same. In Lattice, the template declares the columns, and the grid makes the table. The move is
mostly a change of the template.

## What changes

| Joinery data-table                         | Lattice                                                       |
| ------------------------------------------ | ------------------------------------------------------------- |
| `createTable(() => options)`               | `<LatticeGrid @data @label>`: the grid makes the table        |
| Column defs                                | `<g.Column>` declarations in the block of the grid            |
| Imports from `@ember-joinery/data-table`   | Imports from `@ember-lattice/ember` and `@ember-lattice/core` |
| `<DataTable>` and Joinery `<Table>` markup | `LatticeGrid`                                                 |
| `FlexRender` and `flexComponent(Cell)`     | `@format`, a `<:cell>` block, or a component as `@cell`       |
| `DataTableHarness`                         | `GridHarness` (`@ember-lattice/test-support`)                 |
| An HTML table with all rows in the DOM     | A virtual `role="grid"` with only the rows in view            |
| No keyboard model of its own               | The APG grid keyboard: one tab stop, arrow keys               |

The table options become arguments of the grid. `data` is `@data`, `getRowId` is `@getRowId`,
and `initialState` is `@initialState`. Each column def becomes a `<g.Column>`: `accessorKey` is
`@field`, and `header` is `@label`.

The grid has sorting and row selection by default. A column sorts only with `@sortable={{true}}`.
Give the other features that you use, with their row models, in `@features`.

To keep the table in JS, use the engine form. Change `createTable` to `constructTable`, with the
same options. Then add `coreReactivityFeature: emberReactivityBindings()` to the features. Read
[Engine API](/features/engine-api.md).

## An example

This is the "payments" table of the data-table guide, with sort, selection and pages of 10
rows, on `LatticeGrid`:

<Example @name="migrate-data-table" @title="The data-table example on LatticeGrid" @fullWidth={{true}} />

You do not need pages in Lattice. The grid is virtual, so it shows 100,000 rows as fast as 10.
For data from a server, use a row model in place of pages. Read
[Row models](/data/row-models.md).

## What you get

The data table has no virtualization, no infinite or server row model and no cell editing. It
also has no 2-D keyboard navigation and no saved state. Lattice adds all of them.

## Tests

Change `DataTableHarness` to `GridHarness`. The grid harness finds the grid by its
`aria-label`. It reads the headers, the cells, the sort and the active cell:

```ts
const grid = GridHarness.named(ember(), 'Payments')
await grid.header('Amount').toggleSort()
await assert.harness(grid.cell(0, 'amount')).readsAs('$316.00')
```
