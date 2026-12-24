# Grid UI

`@ember-lattice/ui` has the chrome around a grid. It has filter UIs, the quick filter, the
advanced filter builder, the column menu and the context menu. It also has the columns panel,
the side bar, the status bar, the toolbar and find.

## Configure the grid

Every filter UI writes a filter node of the Lattice protocol as the column filter value. One
filter function, `node`, applies all of them. Give the features of the UI as `@features`, and
the quick filter function as a table option:

```ts
import { globalFilterFn, latticeFilterFns } from '@ember-lattice/ui'

const features = {
  // ...the filtering, faceting and global filtering features and row models
  filterFns: latticeFilterFns,
}
const options = { globalFilterFn }
```

```hbs
<LatticeGrid
  @data={{this.orders}}
  @features={{features}}
  @tableOptions={{options}}
  @label='Orders'
  as |g|
>
  <g.Column @id='customer' @label='Customer' @filterFn='node' @filter='text' />
</LatticeGrid>
```

Give each column `@filterFn='node'`, and the filter UI as `@filter`: `text`, `number`,
`bigint`, `date` or `set`. The client filter and the server use the same filter grammar, so the
rows agree.

- A `bigint` filter has the number ops. It takes integer text only, and compares exactly past
  `Number.MAX_SAFE_INTEGER`. The filter value is the decimal text, because the protocol values
  have no `bigint`. Text such as `1.5` sets no filter and marks the input invalid.
- A column with `@type` (a type of `@ember-lattice/column-types`) and no `@filter` gets the
  filter of its type. Number types get the number filter, and
  `bigint` gets the BigInt filter. `date` and `datetime` get the date filter, and `enum` gets the
  set filter. Other types get the text filter. The ops list is the `filterOps` of the type (with no
  list ops). The input reads through the type `parse`, so `1,500` is 1500. The set filter shows the
  type labels. The floating filter also reads through the type `parse`: `>= 1,500`. The typed filter
  function of `columnType()` reads a tree of leaves, so a set filter with "(Blanks)" filters too.

## Filters, the quick filter and the status bar

<Example @name="ui-filters" @title="Floating filters, quick filter, column menu, status bar" @fullWidth={{true}} />

- Give `GridFloatingFilter` to the grid as `@floatingFilter`. It adds a filter row under the
  headers. A number or a date filter takes an op prefix: `>= 10`, `< 2026-11-15`.
- `QuickFilter` searches the text of every column. Put it in the `toolbar` block of the grid,
  and give it the table of the block.
- `GridColumnMenu` as `@headerEnd` of a column puts a menu button in the header cell. The button is
  not a tab stop. Press F2 on a header to reach it. The menu sorts, pins, hides and groups. On a
  column that can resize, the menu has "Autosize this column" and "Autosize all columns". These
  items size the columns to their rendered content.
- `StatusBar` counts the total, the filtered and the selected rows. Put it in the `statusBar`
  block of the grid.

### Test the filters

`@ember-lattice/test-support` has a harness for each UI part. A part in a grid takes the grid
harness as its parent. The Test tab of the example above has the full test:

```ts
import { ember } from '@harnessed-ts/ember'
import {
  ColumnMenuHarness,
  FloatingFilterHarness,
  GridHarness,
  StatusBarHarness,
} from '@ember-lattice/test-support'

const grid = GridHarness.named(ember(), 'Orders')
const statusBar = new StatusBarHarness(ember())
const expected = makeOrders().filter(order => order.total >= 400).length
await statusBar.total().should.equal('Total: 48')

await FloatingFilterHarness.named(ember(), 'Total', grid).enter('>= 400')
await statusBar.filtered().should.equal(`Filtered: ${expected}`)

const columnMenu = ColumnMenuHarness.named(ember(), 'Region', grid)
const menu = await columnMenu.open()
await menu.isOpen().should.be.true()
```

## The side bar and find

<Example @name="ui-side-bar-find" @title="Side bar and find" @fullWidth={{true}} />

- Put `SideBar` in the `sideBar` block of the grid, with the table of the block:
  `<:sideBar as |grid|><SideBar @table={{grid.table}} /></:sideBar>`. It has a columns panel (an
  APG tree) and a filters panel.
- The columns panel has three zones: Row groups, Values and Column labels (the pivot columns). It
  also has a "Pivot mode" checkbox. Drag a column to a zone, or press Alt+G, Alt+V or Alt+P on it. A
  value has an aggregate select and a "Show as" select. The "Show as" options are no calculation,
  % of grand total, % of row total or % of column total. The ✕ button removes a column from a
  zone. Press Alt+ArrowUp or Alt+ArrowDown on a zone chip to move it in its zone. The row group
  order is the group order.
- The zone state is a `PivotState`: the `rowGroupCols`, `valueCols`, `pivotCols` and `pivotMode`
  of the wire request. Give `@pivot` and `@onPivotChange` to keep the state for a server row
  model. Send the state in the request (`fromAgGrid` reads it). With no `@pivot`, the panel writes
  the `grouping` and `columnPivoting` state of the client table (`applyPivotState`). The Values
  and Column labels zones show when there is `@pivot` or the table has `columnPivotingFeature`.
- A group row and the root total aggregate a column in the Values zone with the zone aggregate.
  A `sum` of a typed column with an exact sum (money, decimal) uses the type sum. Other columns
  aggregate with their `aggregationFn`.
- `pivotView(table)` gives the table for the grid. In pivot mode, it gives a table of the pivot
  result. That table has a column for each row group, then the pivot header groups and value
  columns. Out of pivot mode, it gives the table itself. The pivot table is the engine form:
  the app gives it to the grid as `@table`. Read [Engine API](/features/engine-api.md).

  ```hbs
  <LatticeGrid @table={{pivotView this.table}} @label='Orders' />
  ```

- `FindModel` searches the text of each visible cell. It needs the table of the grid. Give the
  grid a handle from `LatticeGrid.stateHost()` as `@stateHost`. Then make the model in
  `handle.onTable(table => ...)`, as the example does.
- Give the model to the grid as `@find`. Each match then gets `data-find-match`. Give the grid
  handle to `FindBar` as `@grid`. Then the grid scrolls to the current match.

### Test the side bar and find

`SideBarHarness` opens the panels. `columns()` gives the `ColumnsPanelHarness`, and
`filters()` gives the filters panel. `FindBarHarness` types in the find bar. The grid harness
reads the mark of each cell. The Test tab of the example above has the full test:

```ts
const sideBar = new SideBarHarness(ember())
await sideBar.toggle('Columns')
assert.strictEqual(await sideBar.columns().count(), 1, 'the columns tree')

const findBar = new FindBarHarness(ember())
await findBar.find('Grace')
assert.strictEqual(await findBar.matchCount(), '1 of 25')
assert.strictEqual(await grid.cell(1, 'customer').findMatch(), 'current')
await findBar.pressEnter()
assert.strictEqual(await findBar.matchCount(), '2 of 25')
```

In the columns panel, `item(label)` gives a tree item. `zone(name)` gives the "Row groups",
"Values" or "Column labels" zone. A chip in a zone has the aggregate, "Show as", remove and
move actions:

```ts
const panel = sideBar.columns()
await panel.item('Region').press('G', { altKey: true })
assert.deepEqual(await panel.zone('Row groups').columns(), ['Region'])
```

## More components

| Component               | Args                 | Pattern                    |
| ----------------------- | -------------------- | -------------------------- |
| `TextFilter`            | `@column`            | Group of form controls     |
| `NumberFilter`          | `@column`            | Group of form controls     |
| `DateFilter`            | `@column`            | Group of form controls     |
| `SetFilter`             | `@column`            | APG listbox (multi-select) |
| `MultiFilter`           | `@column`, `@join`   | Group of form controls     |
| `AdvancedFilterBuilder` | `@table`, `@onApply` | Form with nested groups    |
| `GridContextMenu`       | `@menu`              | APG menu                   |
| `GroupFilter`           | `@table`             | Group of form controls     |
| `EditableHeader`        | header label slot    | Button and text input      |
| `Toolbar`               | `@table`, `@grid`    | Toolbar with a radio group |

The set filter shows its values in a `LatticeList`, so a long list is virtual.

`GroupFilter` is the filter of a group column. It shows the filter of a source column, by default a
grouped column. When there is more than one, it also shows a select. `@sourceColumns`, `@setFilter`
and `@getFilter` give the source columns and the filter value to another owner.

For the group keys option, give a column the engine `filterFn_groupKeys`. Then give
`groupKeysFilter(table, columnId)` to the group filter:

```hbs
{{#let (groupKeysFilter table 'group') as |keys|}}
  <GroupFilter @table={{table}} @setFilter={{keys.setFilter}} @getFilter={{keys.getFilter}} />
{{/let}}
```

The source filters stay in the group keys filter. The table gets one filter: the group key paths
of the rows that pass. The paths go to the deepest filtered group level. The paths follow a
change of the filters and of the table data. Call `destroy()` on the group keys filter when the
group filter goes away. The UI is the filter of the source column (for example its set filter),
not a group tree.

`EditableHeader` goes in the `@headerLabel` of a column. It shows the label and a rename
button. The button is not a tab stop: press F2 on the header to reach it. A click, Enter or F2
opens a text input in place of the label. Enter calls `@onRename(columnId, name)` of the column,
and Escape closes the input with no change. The app changes the `@label` of the column.

### Test the other components

| Component                    | Harness                                                |
| ---------------------------- | ------------------------------------------------------ |
| `TextFilter`, `NumberFilter` | `ConditionFilterHarness`, also for date, BigInt, typed |
| `SetFilter`                  | `SetFilterHarness`                                     |
| `MultiFilter`                | `MultiFilterHarness`                                   |
| `AdvancedFilterBuilder`      | `AdvancedFilterHarness`                                |
| `GridContextMenu`            | `ContextMenuHarness`                                   |
| `GroupFilter`                | `GroupFilterHarness`                                   |
| `EditableHeader`             | `EditableHeaderHarness`                                |
| `Toolbar`, `QuickFilter`     | `ToolbarHarness`, `QuickFilterHarness`                 |

[The test-support reference](/reference/test-support.md) lists the members of each harness.
