// The chrome of a template-form grid (ADR 0028, FR-9): the grid owns its table, so the toolbar,
// the status bar, the side bar and the context menu get it from the grid API of their block.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { SideBar, StatusBar, Toolbar } from '@ember-lattice/ui'
import { GridHarness, StatusBarHarness } from '@ember-lattice/test-support'
import { createQuery, testId } from '@harnessed-ts/core'
import { LatticeGrid } from '@ember-lattice/ember'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

interface Order {
  id: string
  customer: string
  total: number
}

const orders: Order[] = Array.from({ length: 6 }, (_, i) => ({
  id: `o${i}`,
  customer: `Customer ${i}`,
  total: i * 10,
}))

const columnCount = (table: { getAllLeafColumns(): ReadonlyArray<unknown> }) =>
  table.getAllLeafColumns().length

module('UI | template form chrome', function (hooks) {
  setupRenderingTest(hooks)

  test('the status bar block gets the table of the grid', async function () {
    await render(
      <template>
        <LatticeGrid @data={{orders}} @label="Orders" @rowHeight={{32}}>
          <:columns as |g|>
            <g.SelectionColumn />
            <g.Column @id="customer" @label="Customer" />
          </:columns>
          <:statusBar as |grid|><StatusBar @table={{grid.table}} /></:statusBar>
        </LatticeGrid>
      </template>,
    )
    const statusBar = new StatusBarHarness(ember())
    const grid = GridHarness.named(ember(), 'Orders')
    for (const row of [0, 1, 2]) await grid.toggleRowSelection(row)
    await statusBar.selected().should.equal('Selected: 3')
    // The block renders after the grid root.
    await grid.regions().should.eql(['grid', 'status-bar'])
    await a11yAuditChecked()
  })

  test('the toolbar, side bar and context menu blocks get the grid API', async function () {
    await render(
      <template>
        <LatticeGrid @data={{orders}} @label="Orders" @rowHeight={{32}}>
          <:columns as |g|>
            <g.Column @id="customer" @label="Customer" />
            <g.Column @id="total" @label="Total" />
          </:columns>
          <:toolbar as |grid|><Toolbar @table={{grid.table}} @grid={{grid.root}} /></:toolbar>
          <:sideBar as |grid|><SideBar @table={{grid.table}} /></:sideBar>
          <:contextMenu as |menu|>
            {{#if menu.target}}<p data-testid="menu-columns">{{columnCount menu.table}}</p>{{/if}}
          </:contextMenu>
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Orders')
    // The toolbar renders before the grid root, the side bar in it.
    await grid.regions().should.eql(['toolbar', 'grid', 'side-bar'])
    await grid.cell(0, 'total').dispatch('contextmenu')
    // The context menu API has the table.
    await createQuery(ember(), [], testId('menu-columns')).should.readAs('2')
    await a11yAuditChecked()
  })
})
