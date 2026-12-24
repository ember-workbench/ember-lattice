// The UI on the Grid extension points (contract section 9): the column menu in the header slot,
// the floating filter row, find with scroll to the match, and the side bar region.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { LatticeGrid } from '@ember-lattice/ember'
import { FindBar, FindModel, GridFloatingFilter, SideBar } from '@ember-lattice/ui'
import {
  ColumnMenuHarness,
  FindBarHarness,
  FloatingFilterHarness,
  GridHarness,
  SideBarHarness,
} from '@ember-lattice/test-support'
import ListStyles from 'test-app/list/list-styles'
import OrderColumns from 'test-app/ui/order-columns'
import { features, makeOrders, orderId, orderOptions, orderRows } from 'test-app/ui/fixtures'
import { orderTable } from 'test-app/grid/table-of'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { setupPageSurface } from './page-surface.ts'

/** Polls an async check: `waitUntil` of test-helpers does not await its callback. */
async function eventually(check: () => Promise<boolean>, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) throw new Error('the check did not pass in time')
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

module('UI | on the grid', function (hooks) {
  setupRenderingTest(hooks)
  setupPageSurface(hooks)

  test('GridColumnMenu in the header slot: no tab stop, F2 reaches it, a click does not sort', async function (assert) {
    const rows = orderRows(10)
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
          as |g|
        >
          <OrderColumns @g={{g}} @headerMenus={{true}} />
        </LatticeGrid>
      </template>,
    )
    const table = orderTable(host)
    const grid = GridHarness.named(ember(), 'Orders')
    const menu = ColumnMenuHarness.named(ember(), 'Amount', grid)
    // Not a tab stop.
    await menu.isTabStop().should.be.false()
    await grid.tabStopCount().should.equal(1)
    await menu.choose('Pin to end')
    assert.strictEqual(table.getColumn('amount')!.getIsPinned(), 'end', 'the menu pins')
    assert.false(table.getColumn('amount')!.getIsSorted(), 'no sort from the menu clicks')
    await menu.pressOnHeader('F2')
    // F2 moves the focus to the menu button.
    await menu.isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('GridFloatingFilter in the floating row writes the column filter', async function (assert) {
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
          @floatingFilter={{GridFloatingFilter}}
          as |g|
        >
          <OrderColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const table = orderTable(host)
    const grid = GridHarness.named(ember(), 'Orders')
    assert.strictEqual(
      await grid.self.attribute('aria-rowcount'),
      '23',
      '20 rows, 2 header rows and the floating row',
    )
    const filter = FloatingFilterHarness.named(ember(), 'Amount', grid)
    // Not a tab stop.
    await filter.isTabStop().should.be.false()
    await filter.enter('>= 150')
    assert.deepEqual(table.getColumn('amount')!.getFilterValue(), {
      column: 'amount',
      op: 'gte',
      value: 150,
    })
    // The live region counts.
    await GridHarness.named(ember(), 'Orders').live().should.deep.include({ count: '5 rows' })
    await a11yAuditChecked()
  })

  test('FindBar with @grid marks the matches and scrolls to the current one', async function (assert) {
    // The engine form: FindModel takes the table when it is made, and the grid takes it as @find.
    const table = makeOrders(500)
    const model = new FindModel(table)
    const handle = LatticeGrid.stateHost()
    await render(
      <template>
        <FindBar @model={{model}} @grid={{handle}} />
        <div style="block-size: 300px; display: grid">
          <LatticeGrid
            @table={{table}}
            @label="Orders"
            @rowHeight={{32}}
            @find={{model}}
            @stateHost={{handle}}
          />
        </div>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Orders')
    const findBar = new FindBarHarness(ember())
    await findBar.find('SKU-0420')
    // The rows in view change on the scroll event, after the render.
    await eventually(async () => (await grid.cell(419, 'sku').count()) === 1)
    assert.strictEqual(await grid.cell(420, 'sku').count(), 1, 'the grid scrolled to the match')
    assert.strictEqual(await grid.cell(419, 'sku').count(), 1, 'the rows near it are rendered')
    await grid.cell(420, 'sku').findMatch().should.equal('current')
    await grid.cell(420, 'sku').isActive().should.be.true()
    // The focus stays in the find input.
    await findBar.isInputFocused().should.be.true()
    await findBar.find('Ada')
    await eventually(async () => (await grid.cell(5, 'customer').count()) === 1)
    await grid.cell(0, 'customer').findMatch().should.equal('current')
    await grid.cell(5, 'customer').findMatch().should.equal('match')
    await a11yAuditChecked()
  })

  test('SideBar in the sideBar block sits beside the grid', async function (assert) {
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
          <:sideBar as |grid|>
            <SideBar @table={{grid.table}} />
          </:sideBar>
        </LatticeGrid>
      </template>,
    )
    await GridHarness.named(ember(), 'Orders').regions().should.eql(['grid', 'side-bar'])
    const sideBar = new SideBarHarness(ember())
    await sideBar.should.not.be.absent()
    const grid = await GridHarness.named(ember(), 'Orders').self.boundingBox()
    const side = await sideBar.self.boundingBox()
    assert.true(side.x >= grid.x + grid.width - 1, 'the side bar is at the inline end')
    await sideBar.toggle('Columns')
    assert.strictEqual(await sideBar.columns().count(), 1, 'the columns tree')
    await a11yAuditChecked()
  })
})
