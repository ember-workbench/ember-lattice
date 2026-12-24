---
name: lattice
description: Show lists, feeds, tables, boards and grids in an Ember app with Lattice (LatticeGrid, LatticeList, LatticeBoard, data sources and row models), and test them with the Lattice harnesses. Use when you add or change a grid, a list, a board, its columns, its data from a server, or a test of these.
---

# Lattice

Lattice shows lists, feeds, tables, boards and spreadsheets from one Ember engine. Use it for
each collection of data in an Ember app. Do not write a `<table>` or a long `{{#each}}` list
by hand.

Guide: https://ember-workbench.dev/ember-lattice/guide/

## Install

```bash
pnpm add @ember-lattice/core @ember-lattice/ember @ember-lattice/theme
pnpm add @ember-joinery/ember
```

Lattice needs ember-source 6.12 or later. Load the Joinery tokens and a Joinery theme, then
`lattice.css`:

```css
@import '@ember-joinery/ember/tokens.css';
@import '@ember-joinery/ember/themes/zinc.css';
@import '@ember-joinery/ember/joinery.css';
@import '@ember-lattice/theme/lattice.css';
```

Add `@ember-lattice/data` (server row models), `@ember-lattice/ui` (filters, menus, side bar),
`@ember-lattice/editing`, `@ember-lattice/state`, `@ember-lattice/export` or
`@ember-lattice/charts` when you need them.
See https://ember-workbench.dev/ember-lattice/guide/start/installation.md.

## A grid

```gts
import { LatticeGrid } from '@ember-lattice/ember'

<template>
  <LatticeGrid @data={{orders}} @label='Orders' as |g|>
    <g.SelectionColumn />
    <g.Column @id='id' @label='Order' @align='end' @sortable={{true}} />
    <g.Column @id='customer' @label='Customer' @sortable={{true}} @resizable={{true}} />
    <g.Column @id='total' @label='Total' @align='end'>
      <:cell as |c|>{{money c.value}}</:cell>
    </g.Column>
  </LatticeGrid>
</template>
```

Three rules apply to every grid:

1. Give the grid a parent with a height. Without a height, the grid can not virtualize.
2. Give the grid a `@label`. It is the accessible name, and the harnesses find the grid by it.
3. Ask for each feature on the column (`@sortable`, `@resizable`) or in `@features`.

- `@id` is the column ID and the key of the value, unless you give `@field` or `@value`.
- The grid reuses row elements when you scroll. Keep cell state in `c.state` (the `@state`
  store), not in a `@tracked` field of a cell component.
- Use `constructTable` from `@ember-lattice/core` and `@table` only for generated columns or a
  table that two surfaces share.

Pages: https://ember-workbench.dev/ember-lattice/guide/surfaces/grid.md,
https://ember-workbench.dev/ember-lattice/guide/features/columns.md,
https://ember-workbench.dev/ember-lattice/guide/features/engine-api.md.

## A list and a board

- `LatticeList` shows a virtual list of items with measured heights: lists, feeds, card grids
  and chats. Give `@items`, `@getItemId` and `@label`. `@role` is `list`, `feed` or `listbox`.
  For a feed or a chat, give `@onLoadMore` and `@onLoadPrevious`.
- `LatticeBoard` shows items in lanes (a kanban board). Declare each lane with
  `<b.Lane @key @label>` and the card with `<b.Card as |item|>`. Give `@items`, `@label`,
  `@laneOf` and `@onMove`. The board does not change `@items`: `@onMove` changes the data.

Pages: https://ember-workbench.dev/ember-lattice/guide/surfaces/list.md,
https://ember-workbench.dev/ember-lattice/guide/surfaces/board.md.

## Data from a server

A row model reads its rows from a `DataSource`. Give the model to the grid as `@rowModel`:

```ts
import { InfiniteRowModel } from '@ember-lattice/data'
import { fetchDataSource } from '@ember-lattice/data-fetch'

const source = fetchDataSource({ url: '/orders/rows', getRowId: row => String(row.id) })
const rows = InfiniteRowModel.forGrid({ source, blockSize: 100 })
```

- `fetchDataSource` sends the Lattice wire protocol over `fetch`.
- `warpDriveDataSource` (`@ember-lattice/data-warp-drive`) sends each request through the
  WarpDrive store.
- `arrayDataSource(rows, allowList)` from `@ember-lattice/data` answers from memory. Use it in
  tests, demos and small sets.

Pages: https://ember-workbench.dev/ember-lattice/guide/data/data-sources.md,
https://ember-workbench.dev/ember-lattice/guide/data/row-models.md.

## Tests

Use the harnesses of `@ember-lattice/test-support` and the `.should` matchers of
`@harnessed-ts/should`. Do not query the DOM or use CSS selectors in a component test.

```bash
pnpm add -D @ember-lattice/test-support @harnessed-ts/ember @harnessed-ts/qunit @harnessed-ts/should
```

In `tests/test-helper.ts`, import `@harnessed-ts/should/register` and call `install(QUnit)`
from `@harnessed-ts/qunit` one time.

```gts
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'

test('it sorts by total', async function () {
  await render(<template><OrdersGrid /></template>)
  const grid = GridHarness.named(ember(), 'Orders')

  await grid.rowCount.should.equal(48)
  await grid.header('Total').toggleSort()
  await grid.header('Total').sort.should.equal('ascending')
  await grid.cell(0, 'total').text.should.equal('10')
})
```

- Await each `should`. Do not put `.should` on an action (a method that gives nothing).
- Find each surface by its label: `GridHarness.named`, `ListHarness.named(env, label, role)`,
  `BoardHarness.named`, `SheetHarness.named`, `ChartHarness.named`.
- The filters, menus, side bar and editors have harnesses too (`ColumnMenuHarness`,
  `SetFilterHarness`, `GridEditHarness` and others).
- A harness has no member for your read or action? Add the member to the harness. Do not
  query the DOM in the test.

Page: https://ember-workbench.dev/ember-lattice/guide/reference/test-support.md.

## Workbench rules

- **Tests:** a component, integration or acceptance test uses a Harnessed harness and the
  `@harnessed-ts/should` matchers. Plain logic with no UI can use the assertions of the test
  runner.
- **UI around the grid:** a demo, a story or an app screen uses the components of Joinery
  (`@ember-joinery/ember`), not a raw `<button>`, `<input>` or `<select>`. Forms use Formwright.
- **Closed sets:** a closed set of string values in Ember code (for example the lanes of a
  board, or an order status) is a Real Enums class from `@real-enums/core`, not a string union.
