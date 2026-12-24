// LatticeGrid: row selection, with a checkbox column and the keys of section 3.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import type { DemoTable } from 'test-app/grid/fixtures'
import { demoTable } from 'test-app/grid/table-of'

const grid = () => GridHarness.named(ember(), 'Orders')
const selected = (table: DemoTable) => Object.keys(table.atoms.rowSelection.get()).sort()

module('Grid | row selection', function (hooks) {
  setupRenderingTest(hooks)

  test('the checkbox column selects a row, and the row has aria-selected', async function (assert) {
    const data = demoRows(10)
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @stateHost={{host}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} @selection={{true}} />
        </LatticeGrid>
      </template>,
    )
    const table = demoTable(host)
    const multi = createQuery(ember(), [], role('grid', { name: 'Orders' }))
    assert.strictEqual(await multi.attribute('aria-multiselectable'), 'true')
    await grid().columnCount.should.equal(3)
    // The checkbox is not a tab stop.
    await grid().rowCheckbox(1).should.eql({ name: 'Select row', checked: 'false', tabIndex: '-1' })
    await grid().cell(1, 'c0').isSelected.should.be.false()
    await grid().toggleRowSelection(1)
    assert.deepEqual(selected(table), ['r1'])
    await grid().cell(1, 'c0').isSelected.should.be.true()
    await grid().rowCheckbox(1).should.eql({ name: 'Select row', checked: 'true', tabIndex: '-1' })
    // One tab stop.
    await grid().tabStopCount.should.equal(1)
    await a11yAuditChecked()
  })

  test('a click on a checkbox moves the focus to its selection cell, so the arrow keys work', async function (assert) {
    const data = demoRows(10)
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @stateHost={{host}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} @selection={{true}} />
        </LatticeGrid>
      </template>,
    )
    const table = demoTable(host)
    await grid().toggleRowSelection(2)
    assert.deepEqual(selected(table), ['r2'])
    // The selection cell has focus, and is the tab stop.
    const focused = await grid().focusedCell()
    assert.strictEqual(focused?.rowIndex, 2)
    await grid().cell(2, focused!.column).isActive.should.be.true()
    await grid().press('ArrowRight')
    // ArrowRight moves on.
    await grid().focusedCell.should.eql({ rowIndex: 2, column: 'c0' })
    await a11yAuditChecked()
  })

  test('Space toggles the row, Shift+Space selects it, Ctrl+A selects all rows', async function (assert) {
    const data = demoRows(5)
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @stateHost={{host}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} @selection={{true}} />
        </LatticeGrid>
      </template>,
    )
    const table = demoTable(host)
    const first = grid().cell(0, 'c0')
    await first.focus()
    await first.press(' ', {})
    assert.deepEqual(selected(table), ['r0'], 'Space selects')
    await first.press(' ', {})
    assert.deepEqual(selected(table), [], 'Space again clears')
    await first.press(' ', { shiftKey: true })
    await first.press(' ', { shiftKey: true })
    assert.deepEqual(selected(table), ['r0'], 'Shift+Space selects and does not clear')
    await first.press('A', { ctrlKey: true })
    assert.deepEqual(selected(table), ['r0', 'r1', 'r2', 'r3', 'r4'], 'Ctrl+A')
    await grid().cell(2, 'c0').isSelected.should.be.true()
    await a11yAuditChecked()
  })
})
