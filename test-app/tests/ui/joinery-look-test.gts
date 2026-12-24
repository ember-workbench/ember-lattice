// The UI chrome renders Joinery's styled components (`@ember-joinery/ember`), so `joinery.css`
// styles it: each part has the `data-slot` of its Joinery component. The roles and names stay the
// same, and the other UI tests check them through the harnesses.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { createQuery, role } from '@harnessed-ts/core'
import type { Selector } from '@harnessed-ts/core'
import { tracked } from '@glimmer/tracking'
import { LatticeGrid } from '@ember-lattice/ember'
import {
  AdvancedFilterBuilder,
  ColumnMenu,
  ColumnsPanel,
  ConditionFilter,
  EMPTY_PIVOT,
  FindBar,
  FindModel,
  FloatingFilter,
  GridContextMenu,
  GroupFilter,
  SetFilter,
  SideBar,
  Toolbar,
} from '@ember-lattice/ui'
import type { PivotState } from '@ember-lattice/ui'
import {
  AdvancedFilterHarness,
  ColumnMenuHarness,
  ColumnsPanelHarness,
  ConditionFilterHarness,
  ContextMenuHarness,
  FindBarHarness,
  FloatingFilterHarness,
  GridHarness,
  GroupFilterHarness,
  QuickFilterHarness,
  SetFilterHarness,
  SideBarHarness,
  ToolbarHarness,
} from '@ember-lattice/test-support'
import OrderColumns from 'test-app/ui/order-columns'
import {
  features,
  makeOrders,
  makePivotOrders,
  orderId,
  orderOptions,
  orderRows,
} from 'test-app/ui/fixtures'
import { uiColumn } from 'test-app/grid/table-of'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { inDarkTheme, setupPageSurface } from './page-surface.ts'

/** The `data-slot` of each element with this role in a scope (a harness scope, or the page). */
const slots = (kind: string, scope: readonly Selector[] = [], name?: string) =>
  createQuery(ember(), scope, role(kind, name === undefined ? undefined : { name })).map(el =>
    el.attribute('data-slot'),
  )

/** The `data-slot` of the host element of a harness. */
const slotOf = (harness: { self: { attribute(name: string): Promise<string | null> } }) =>
  harness.self.attribute('data-slot')

class Pivot {
  @tracked state: PivotState = {
    ...EMPTY_PIVOT,
    rowGroupCols: [{ id: 'city', displayName: 'City', field: 'city' }],
    valueCols: [{ id: 'amount', displayName: 'Amount', field: 'amount', aggFunc: 'sum' }],
  }
  set = (next: PivotState) => (this.state = next)
}

module('UI | Joinery look', function (hooks) {
  setupRenderingTest(hooks)
  setupPageSurface(hooks)

  test('the side bar is a Joinery Tabs; the columns tree shows Joinery checkboxes', async function (assert) {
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
    assert.dom('.lt-side-bar').hasAttribute('data-slot', 'tabs')
    assert.deepEqual(await slots('tab'), ['tabs-trigger', 'tabs-trigger'])
    assert.strictEqual(await slotOf(new SideBarHarness(ember())), 'tabs-list')
    assert.deepEqual(await slots('tabpanel'), ['tabs-content'])
    const items = await createQuery(ember(), [], role('treeitem')).texts()
    assert.true(items.length > 0)
    for (const text of items) assert.false(/[☑☐▣]/u.test(text), 'no check glyph')
    // A decorative checkbox: the Joinery checkbox is aria-hidden, so no item has a checkbox role.
    assert.deepEqual(await slots('checkbox', [role('tree')]), [])
    assert.strictEqual(
      document.querySelectorAll('[role="treeitem"] [data-slot="checkbox"][aria-hidden="true"]')
        .length,
      items.length,
    )
    assert.strictEqual(
      await new ColumnsPanelHarness(ember()).item('City').checked(),
      'true',
      'the item keeps aria-checked',
    )
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the zones: Pivot mode is a Joinery checkbox, a chip is a badge with Joinery selects and button', async function (assert) {
    // The engine form: the zones of the columns panel need the client pivot of the engine.
    const table = makePivotOrders(4)
    const pivot = new Pivot()
    await render(
      <template>
        <ColumnsPanel @table={{table}} @pivot={{pivot.state}} @onPivotChange={{pivot.set}} />
      </template>,
    )
    assert.deepEqual(await slots('checkbox', [], 'Pivot mode'), ['checkbox'])
    const panel = new ColumnsPanelHarness(ember())
    const chips = [panel.zone('Row groups').chip('City'), panel.zone('Values').chip('Amount')]
    const all = async (read: (scope: Selector[]) => Promise<unknown[]>) =>
      (await Promise.all(chips.map(chip => read(chip._scope)))).flat()
    assert.deepEqual(await Promise.all(chips.map(slotOf)), ['badge', 'badge'])
    assert.deepEqual(await all(scope => slots('combobox', scope)), [
      'native-select',
      'native-select',
    ])
    assert.deepEqual(await all(scope => slots('button', scope)), ['button', 'button'])
    // An icon, not a ✕ glyph.
    assert.deepEqual(await all(scope => createQuery(ember(), scope, role('button')).texts()), [
      '',
      '',
    ])
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the filters use Joinery inputs, native selects and checkboxes', async function (assert) {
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
            {{#let (uiColumn grid.table "customer") as |customer|}}
              <ConditionFilter @column={{customer}} />
              <SetFilter @column={{uiColumn grid.table "city"}} />
              <FloatingFilter @column={{customer}} />
            {{/let}}
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const condition = ConditionFilterHarness.named(ember(), 'Customer')._scope
    assert.deepEqual(await slots('combobox', condition), ['native-select'])
    assert.deepEqual(await slots('textbox', condition), ['input'])
    const set = SetFilterHarness.named(ember(), 'City')._scope
    assert.deepEqual(await slots('searchbox', set), ['input'])
    assert.deepEqual(await slots('checkbox', set), ['checkbox'])
    for (const text of await createQuery(ember(), set, role('checkbox')).texts())
      assert.false(text.includes('✓'), 'no check glyph')
    assert.strictEqual(await slotOf(FloatingFilterHarness.named(ember(), 'Customer')), 'input')
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the advanced filter builder uses Joinery selects and buttons', async function (assert) {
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
    const builder = new AdvancedFilterHarness(ember())._scope
    assert.deepEqual(await slots('combobox', builder), ['native-select'])
    assert.deepEqual(await slots('button', builder), ['button', 'button', 'button', 'button'])
    const apply = createQuery(ember(), builder, role('button', { name: 'Apply' }))
    assert.strictEqual(await apply.attribute('data-variant'), 'default')
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the group filter select is a Joinery native select', async function (assert) {
    const rows = orderRows(10)
    const initial = { grouping: ['city', 'customer'] }
    await render(
      <template>
        <LatticeGrid
          @data={{rows}}
          @getRowId={{orderId}}
          @features={{features}}
          @tableOptions={{orderOptions}}
          @initialState={{initial}}
          @label="Orders"
          @rowHeight={{32}}
        >
          <:columns as |g|><OrderColumns @g={{g}} /></:columns>
          <:toolbar as |grid|>
            <GroupFilter @table={{grid.table}} />
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const group = new GroupFilterHarness(ember())._scope
    assert.deepEqual(await slots('combobox', group, 'Filter column'), ['native-select'])
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the toolbar and the find bar: Joinery input, buttons and icons', async function (assert) {
    // The engine form: FindModel takes the table when it is made, before a template-form grid.
    const table = makeOrders(10)
    const model = new FindModel(table)
    await render(
      <template>
        <Toolbar @table={{table}} />
        <FindBar @model={{model}} />
      </template>,
    )
    const toolbar = new ToolbarHarness(ember())
    assert.strictEqual(await slotOf(new QuickFilterHarness(ember(), toolbar._scope)), 'input')
    assert.deepEqual(await slots('radio', toolbar._scope), ['button', 'button', 'button'])
    const find = new FindBarHarness(ember())._scope
    assert.deepEqual(await slots('searchbox', find), ['input'])
    assert.deepEqual(await slots('button', find), ['button', 'button'])
    // Icons, not arrow glyphs.
    assert.deepEqual(await createQuery(ember(), find, role('button')).texts(), ['', ''])
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the column menu is a Joinery dropdown menu with a ghost icon button', async function (assert) {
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
          <:toolbar as |grid|>
            <ColumnMenu @column={{uiColumn grid.table "city"}} />
          </:toolbar>
        </LatticeGrid>
      </template>,
    )
    const trigger = ColumnMenuHarness.named(ember(), 'City')
    assert.true((await trigger.self.attribute('class'))!.split(' ').includes('jn-button'))
    assert.strictEqual(await trigger.self.attribute('data-variant'), 'ghost')
    // An icon, not a ⋮ glyph.
    assert.strictEqual(await trigger.self.text(), '')
    const opened = await trigger.open()
    assert.strictEqual(await slotOf(opened), 'dropdown-menu-content')
    // The menu is in the top layer, outside the test container. It fades in: wait for it.
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!
    await Promise.all(menu.getAnimations().map(a => a.finished.catch(() => undefined)))
    await a11yAuditChecked(menu)
    await inDarkTheme(() => a11yAuditChecked(menu))
  })

  test('the context menu has the Joinery context menu look', async function (assert) {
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
          <:contextMenu as |menu|>
            <GridContextMenu @menu={{menu}}>
              <:export as |m|><m.Item>Export CSV</m.Item></:export>
            </GridContextMenu>
          </:contextMenu>
        </LatticeGrid>
      </template>,
    )
    const menu = new ContextMenuHarness(ember())
    await menu.openOn(GridHarness.named(ember(), 'Orders').cell(1, 'customer'))
    assert.strictEqual(await slotOf(menu), 'context-menu-content')
    const items = await slots('menuitem', menu._scope)
    assert.true(items.length > 0)
    for (const slot of items) assert.strictEqual(slot, 'context-menu-item')
    assert.deepEqual(await slots('menuitemcheckbox', menu._scope), ['context-menu-checkbox-item'])
    for (const slot of await slots('separator', menu._scope))
      assert.strictEqual(slot, 'context-menu-separator')
    assert.dom('.lt-body [data-slot]:not(.lt-row), .lt-body [class*="jn-"]').doesNotExist()
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })

  test('the side bar in a grid puts nothing of Joinery in the rows', async function (assert) {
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
            <SideBar @table={{grid.table}} @defaultPanel="filters" />
          </:sideBar>
        </LatticeGrid>
      </template>,
    )
    await new SideBarHarness(ember()).openPanel().should.equal('Filters')
    assert.dom('.lt-body [class*="jn-"]').doesNotExist('no Joinery class in the body')
    await a11yAuditChecked()
    await inDarkTheme(() => a11yAuditChecked())
  })
})
