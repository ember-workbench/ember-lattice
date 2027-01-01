// LatticeGrid: the "no rows" and loading overlays, cell tooltips, and touch input (ADR 0018).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, render, rerender, scrollTo, triggerEvent, waitUntil } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { createQuery, role } from '@harnessed-ts/core'
import { GridHarness } from '@ember-lattice/test-support'
import { tracked } from '@glimmer/tracking'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridContextTarget } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'

const orders = () => GridHarness.named(ember(), 'Orders')
/** The pointer fields of one touch. */
const touchAt = (x = 10, y = 10) => ({
  pointerType: 'touch',
  pointerId: 7,
  isPrimary: true,
  button: 0,
  clientX: x,
  clientY: y,
})

class Flags {
  @tracked loading = true
}

module('Grid | overlays', function (hooks) {
  setupRenderingTest(hooks)

  test('a grid with no rows shows "No rows" in a status outside the grid', async function (assert) {
    const data = demoRows(0)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    // The message is a child of the grid root, outside role=grid.
    await orders().overlayMessage().should.deep.include({ text: 'No rows' })
    const status = createQuery(ember(), [], role('status', { name: 'Grid status' }))
    assert.strictEqual(await status.count(), 1, 'the message is a status')
    await a11yAuditChecked()
  })

  test('@loading shows the loading overlay; rows and no load show none', async function (assert) {
    const data = demoRows(5)
    const flags = new Flags()
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          @loading={{flags.loading}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    await grid.overlayMessage().should.deep.include({ text: 'Loading…' })
    assert.strictEqual(await grid.self.attribute('aria-busy'), 'true')
    flags.loading = false
    await rerender()
    await grid.overlayMessage().should.be.null()
    assert.strictEqual(await grid.self.attribute('aria-busy'), null)
    await a11yAuditChecked()
  })
})

module('Grid | tooltips', function (hooks) {
  setupRenderingTest(hooks)

  test('a column tooltip shows on hover and on focus, with aria-describedby', async function (assert) {
    const tooltip = (value: unknown) => `Value ${String(value)}`
    const data = demoRows(5)
    const columnArgs = { 1: { tooltip } }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    await grid.cell(0, 'c1').dispatch('mouseover')
    // The tooltip has role=tooltip and is a child of the grid root, outside the grid.
    const tip = await grid.popup('tooltip')
    assert.strictEqual(tip?.text, 'Value 0:1')
    await grid.cell(0, 'c1').describedBy().should.eql([tip!.id])
    await grid.cell(0, 'c1').dispatch('mouseout')
    await grid.popup('tooltip').should.be.null()
    await grid.cell(0, 'c1').describedBy().should.eql([])

    await grid.cell(1, 'c1').focus()
    await grid.cell(1, 'c1').descriptions().should.eql(['Value 1:1'])
    await grid.popup('tooltip').should.deep.include({ text: 'Value 1:1' })
    await a11yAuditChecked()
    await grid.cell(1, 'c1').press('Escape')
    // Escape hides it.
    await grid.popup('tooltip').should.be.null()
    await grid.cell(1, 'c0').focus()
    // A column with no tooltip shows none.
    await grid.popup('tooltip').should.be.null()
    await a11yAuditChecked()
  })
})

module('Grid | touch', function (hooks) {
  setupRenderingTest(hooks)

  test('a touch scroll moves the rows, and a tap focuses a cell', async function () {
    const data = demoRows(1000)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    // shortcut: the touch goes to the scroller, which has no role.
    const scroller = find('.lt-scroller') as HTMLElement
    await triggerEvent(scroller, 'pointerdown', touchAt())
    await scrollTo(scroller, 0, 400 * 32)
    await triggerEvent(scroller, 'pointerup', touchAt())
    // The rows in view render.
    await grid.renderedRowIndexes().should.include(402)
    const tapped = grid.cell(401, 'c1')
    // A tap: a touch press and release, then the click that the browser sends.
    await tapped.dispatch('pointerdown', touchAt())
    await tapped.dispatch('pointerup', touchAt())
    await tapped.click()
    await tapped.isFocused().should.be.true()
    await tapped.isActive().should.be.true()
    // One tab stop.
    await grid.tabStopCount().should.equal(1)
    await a11yAuditChecked()
  })

  test('a long press opens the context menu of the cell', async function (assert) {
    const data = demoRows(10)
    const seen: GridContextTarget[] = []
    const onMenu = (target: GridContextTarget) => seen.push(target)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          @onCellContextMenu={{onMenu}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    const pressed = grid.cell(2, 'c1')
    await pressed.dispatch('pointerdown', touchAt())
    await waitUntil(() => seen.length > 0, { timeout: 2000 })
    assert.strictEqual(seen[0]?.row.id, 'r2')
    assert.strictEqual(seen[0]?.column.id, 'c1')
    assert.false(seen[0]?.keyboard)
    await pressed.dispatch('pointerup', touchAt())
    // The browser can send its own contextmenu event after a long press: it is ignored.
    await pressed.dispatch('contextmenu')
    assert.strictEqual(seen.length, 1, 'one request')

    // A press that moves is a scroll, not a long press.
    const moved = grid.cell(3, 'c1')
    await moved.dispatch('pointerdown', touchAt())
    await moved.dispatch('pointermove', touchAt(10, 60))
    await new Promise(resolve => setTimeout(resolve, 700))
    assert.strictEqual(seen.length, 1, 'no menu for a moved press')
    await moved.dispatch('pointerup', touchAt(10, 60))
    await a11yAuditChecked()
  })
})
