// The side bar, the status bar, the toolbar and find.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { FindBar, FindModel, SideBar, StatusBar, Toolbar } from '@ember-lattice/ui'
import {
  FindBarHarness,
  SideBarHarness,
  StatusBarHarness,
  ToolbarHarness,
} from '@ember-lattice/test-support'
import { LatticeGrid } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import OrderColumns from 'test-app/ui/order-columns'
import { features, makeOrders, orderId, orderOptions, orderRows } from 'test-app/ui/fixtures'
import { orderTable } from 'test-app/grid/table-of'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { setupPageSurface } from './page-surface.ts'

module('UI | side bar', function (hooks) {
  setupRenderingTest(hooks)
  setupPageSurface(hooks)

  test('the tabs open the columns panel and the filters panel', async function (assert) {
    const rows = orderRows(5)
    await render(
      <template>
        <ListStyles />
        <LatticeGrid
          @data={{rows}}
          @getRowId={{orderId}}
          @features={{features}}
          @tableOptions={{orderOptions}}
          @label="Orders"
          @rowHeight={{32}}
        >
          <:columns as |g|><OrderColumns @g={{g}} /></:columns>
          <:sideBar as |grid|><SideBar @table={{grid.table}} /></:sideBar>
        </LatticeGrid>
      </template>,
    )
    const sideBar = new SideBarHarness(ember())
    await sideBar.label().should.equal('Tool panels')
    await sideBar.tabs().should.eql(['Columns', 'Filters'])
    // Closed at first.
    await sideBar.openPanel().should.be.null()
    await sideBar.toggle('Columns')
    await sideBar.openPanel().should.equal('Columns')
    assert.strictEqual(await sideBar.columns().count(), 1, 'the columns tree')
    await sideBar.toggle('Filters')
    await sideBar.filters().hasFilter('Customer').should.be.true()
    await sideBar.filters().hasFilter('City').should.be.true()
    await sideBar.toggle('Filters')
    // A second click closes it.
    await sideBar.openPanel().should.be.null()
    await a11yAuditChecked()
  })
})

module('UI | status bar', function (hooks) {
  setupRenderingTest(hooks)
  setupPageSurface(hooks)

  test('it counts the total, filtered and selected rows, and yields a slot', async function () {
    const rows = orderRows(20)
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <LatticeGrid
          @data={{rows}}
          @getRowId={{orderId}}
          @features={{features}}
          @tableOptions={{orderOptions}}
          @stateHost={{host}}
          @label="Orders"
          @rowHeight={{32}}
        >
          <:columns as |g|><OrderColumns @g={{g}} /></:columns>
          <:statusBar as |grid|>
            <StatusBar @table={{grid.table}}><span class="agg">Sum: 5</span></StatusBar>
          </:statusBar>
        </LatticeGrid>
      </template>,
    )
    const table = orderTable(host)
    const statusBar = new StatusBarHarness(ember())
    await statusBar.text().should.equal('Total: 20 Sum: 5')
    // No filter: no filtered count.
    await statusBar.filtered().should.be.null()
    table.getColumn('customer')!.setFilterValue({ column: 'customer', op: 'eq', value: 'Ada' })
    table.setRowSelection({ o0: true, o5: true })
    await settled()
    await statusBar.total().should.equal('Total: 20')
    await statusBar.filtered().should.equal('Filtered: 4')
    await statusBar.selected().should.equal('Selected: 2')
    await a11yAuditChecked()
  })
})

module('UI | toolbar', function (hooks) {
  setupRenderingTest(hooks)
  setupPageSurface(hooks)

  test('a toolbar with the quick filter, the density switch and an export slot', async function (assert) {
    const rows = orderRows(20)
    await render(
      <template>
        <LatticeGrid
          @data={{rows}}
          @getRowId={{orderId}}
          @features={{features}}
          @tableOptions={{orderOptions}}
          @label="Orders"
          @rowHeight={{32}}
        >
          <:columns as |g|><OrderColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <Toolbar @table={{grid.table}} @grid={{grid.root}}>
              <:export><button type="button">Export CSV</button></:export>
            </Toolbar>
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const toolbar = new ToolbarHarness(ember())
    await toolbar.label().should.equal('Grid tools')
    assert.strictEqual(await toolbar.quickFilter.count(), 1, 'the quick filter')
    // The export block.
    await toolbar.hasButton('Export CSV').should.be.true()
    await toolbar.densities().should.eql(['Compact', 'Normal', 'Comfortable'])
    await toolbar.setDensity('Compact')
    const grid = createQuery(ember(), [], role('grid'))
    assert.strictEqual(await grid.attribute('data-lt-density'), 'compact')
    await toolbar.density().should.equal('Compact')
    await a11yAuditChecked()
  })
})

module('UI | find', function (hooks) {
  setupRenderingTest(hooks)
  setupPageSurface(hooks)

  test('the find model searches the cell text, with next and previous', function (assert) {
    // The engine form: FindModel takes the table when it is made, before a template-form grid.
    const table = makeOrders(20)
    const model = new FindModel(table)
    model.query = 'lima'
    assert.strictEqual(model.count, 5)
    assert.deepEqual(model.current, { rowId: 'o2', columnId: 'city' })
    assert.strictEqual(model.matchAt('o2', 'city'), 'current')
    assert.strictEqual(model.matchAt('o6', 'city'), 'match')
    assert.strictEqual(model.matchAt('o6', 'customer'), undefined)
    model.previous()
    assert.deepEqual(model.current, { rowId: 'o18', columnId: 'city' }, 'previous wraps')
    model.next()
    model.next()
    assert.deepEqual(model.current, { rowId: 'o6', columnId: 'city' })
    model.query = ''
    assert.strictEqual(model.count, 0)
    assert.strictEqual(model.current, undefined)
  })

  test('the find bar shows the count, and Enter goes to the next match', async function (assert) {
    // The engine form: FindModel takes the table when it is made, before a template-form grid.
    const table = makeOrders(20)
    const model = new FindModel(table)
    await render(<template><FindBar @model={{model}} /></template>)
    const findBar = new FindBarHarness(ember())
    assert.strictEqual(await findBar.count(), 1)
    await findBar.find('lima')
    await findBar.matchCount().should.equal('1 of 5')
    await findBar.pressEnter()
    await findBar.matchCount().should.equal('2 of 5')
    await findBar.previous()
    await findBar.previous()
    await findBar.matchCount().should.equal('5 of 5')
    await findBar.next()
    // Next wraps.
    await findBar.matchCount().should.equal('1 of 5')
    await findBar.buttonNames().should.eql(['Previous match', 'Next match'])
    await a11yAuditChecked()
  })
})
