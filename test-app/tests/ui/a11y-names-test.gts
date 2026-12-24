// Each UI part has a role and a unique accessible name, so assistive technology and the
// harnesses find it by role and name.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { createQuery, role } from '@harnessed-ts/core'
import type { Selector } from '@harnessed-ts/core'
import { LatticeGrid } from '@ember-lattice/ember'
import {
  AdvancedFilterBuilder,
  ColumnsPanel,
  EditableHeader,
  MultiFilter,
  SideBar,
  StatusBar,
} from '@ember-lattice/ui'
import {
  AdvancedFilterHarness,
  ColumnsPanelHarness,
  EditableHeaderHarness,
  MultiFilterHarness,
  SideBarHarness,
  StatusBarHarness,
} from '@ember-lattice/test-support'
import OrderColumns from 'test-app/ui/order-columns'
import { features, makePivotOrders, orderId, orderOptions, orderRows } from 'test-app/ui/fixtures'
import { orderTable, uiColumn } from 'test-app/grid/table-of'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { inDarkTheme, setupPageSurface } from './page-surface.ts'

/** The number of elements with this role and accessible name, in a scope. */
const named = (kind: string, name: string, scope: Selector[] = []) =>
  createQuery(ember(), scope, role(kind, { name })).count()

module('UI | roles and names', function (hooks) {
  setupRenderingTest(hooks)
  setupPageSurface(hooks)

  test('the status bar is a named status', async function (assert) {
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
          <:statusBar as |grid|>
            <StatusBar @table={{grid.table}} />
          </:statusBar>
        </LatticeGrid>
      </template>,
    )
    assert.strictEqual(await named('status', 'Grid status'), 1)
    await new StatusBarHarness(ember()).total().should.equal('Total: 20')
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the side bar is a named region with the tab list and the panel', async function (assert) {
    const rows = orderRows(5)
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
          <:sideBar as |grid|>
            <SideBar @table={{grid.table}} @defaultPanel="columns" />
          </:sideBar>
        </LatticeGrid>
      </template>,
    )
    const region = [role('region', { name: 'Tool panels' })]
    assert.strictEqual(await createQuery(ember(), [], region[0]!).count(), 1, 'a region')
    assert.strictEqual(
      await createQuery(ember(), region, role('tablist')).count(),
      1,
      'with the tab list',
    )
    assert.strictEqual(
      await createQuery(ember(), region, role('tabpanel')).count(),
      1,
      'and the panel',
    )
    await new SideBarHarness(ember()).openPanel().should.equal('Columns')
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the columns panel is a named group with the tree, Pivot mode and the zones', async function (assert) {
    // The engine form: the zones of the columns panel need the client pivot of the engine.
    const table = makePivotOrders(4)
    await render(<template><ColumnsPanel @table={{table}} /></template>)
    const panel = [role('group', { name: 'Column tools' })]
    assert.strictEqual(await named('group', 'Column tools'), 1, 'a group')
    assert.strictEqual(await createQuery(ember(), panel, role('tree')).count(), 1, 'with the tree')
    assert.strictEqual(await named('checkbox', 'Pivot mode', panel), 1, 'Pivot mode')
    const harness = new ColumnsPanelHarness(ember())
    // The three zones.
    await harness.hasZone('Row groups').should.be.true()
    await harness.hasZone('Column labels').should.be.true()
    await harness.label().should.equal('Columns')
    await harness.hasZone('Values').should.be.true()
    await harness.pivotMode().should.be.false()
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the parts of a multi filter have their own names', async function (assert) {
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
        >
          <:columns as |g|><OrderColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <MultiFilter @column={{uiColumn grid.table "city"}} />
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const table = orderTable(host)
    const city = table.getColumn('city')!
    assert.strictEqual(await named('group', 'Filter City'), 1, 'one outer group')
    assert.strictEqual(await named('group', 'Filter City by condition'), 1)
    assert.strictEqual(await named('group', 'Filter City by values'), 1)
    const multi = MultiFilterHarness.named(ember(), 'City')
    await multi.condition().chooseOp('eq')
    await multi.condition().enter('Lima')
    assert.deepEqual(city.getFilterValue(), { column: 'city', op: 'eq', value: 'Lima' })
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('each group and condition of the advanced filter has a positional name', async function (assert) {
    const rows = orderRows(10)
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
            <AdvancedFilterBuilder @table={{grid.table}} />
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const builder = new AdvancedFilterHarness(ember())
    const root = await builder.group('root')
    await root.addCondition()
    await root.addGroup()
    const nested = await builder.group('1')
    await nested.addCondition()
    assert.strictEqual(await named('group', 'Group 1'), 1)
    assert.strictEqual(await named('group', 'Condition 1.1'), 1)
    assert.strictEqual(await named('group', 'Group 1.2'), 1)
    assert.strictEqual(await named('group', 'Condition 1.2.1'), 1)
    await (await builder.condition('1.0')).enter('Ada')
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the rename button names the label that shows', async function () {
    const rows = orderRows(3)
    await render(
      <template>
        <LatticeGrid
          @data={{rows}}
          @getRowId={{orderId}}
          @features={{features}}
          @tableOptions={{orderOptions}}
          @label="Orders"
          as |g|
        >
          <OrderColumns @g={{g}} @headerLabel={{EditableHeader}} />
        </LatticeGrid>
      </template>,
    )
    // The button "Rename Customer" is in the header that shows the label "Customer".
    await EditableHeaderHarness.named(ember(), 'Customer').label().should.equal('Customer')
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })
})
