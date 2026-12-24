// LatticeGrid: one tab stop and the APG grid keys (docs/prd/2026-12-01-m2-grid-contract/index.html, section 3).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { until } from '../helpers/until.ts'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridColumn, GridRow } from '@ember-lattice/ember'
import { makeTable } from 'test-app/grid/fixtures'

const ROW_H = 32
const orders = () => GridHarness.named(ember(), 'Orders')

module('Grid | keyboard', function (hooks) {
  setupRenderingTest(hooks)

  test('the arrow keys, Home and End move the active cell and the one tab stop', async function (assert) {
    const table = makeTable({ rowCount: 100, colCount: 4 })
    await render(
      <template><LatticeGrid @table={{table}} @label="Orders" @rowHeight={{ROW_H}} /></template>,
    )
    const grid = orders()
    await grid.cell(0, 'c0').focus()
    await grid.pressFocused('ArrowDown')
    assert.strictEqual(await grid.focusedPart(), 'cell 1 c0', 'ArrowDown')
    await grid.pressFocused('ArrowRight')
    assert.strictEqual(await grid.focusedPart(), 'cell 1 c1', 'ArrowRight')
    await grid.pressFocused('ArrowLeft')
    await grid.pressFocused('ArrowLeft')
    assert.strictEqual(await grid.focusedPart(), 'cell 1 c0', 'ArrowLeft stops at the first column')
    await grid.pressFocused('End')
    assert.strictEqual(await grid.focusedPart(), 'cell 1 c3', 'End')
    await grid.pressFocused('Home')
    assert.strictEqual(await grid.focusedPart(), 'cell 1 c0', 'Home')
    await grid.pressFocused('ArrowUp')
    await grid.pressFocused('ArrowUp')
    assert.strictEqual(await grid.focusedPart(), 'header c0', 'ArrowUp goes to the header row')
    await grid.pressFocused('ArrowUp')
    assert.strictEqual(await grid.focusedPart(), 'header c0', 'and stops there')
    // One tab stop.
    await grid.tabStopCount().should.equal(1)
    await a11yAuditChecked()
  })

  test('Ctrl+End and Ctrl+Home go to the last and the first cell, through the virtual range', async function (assert) {
    const table = makeTable({ rowCount: 10_000, colCount: 4 })
    await render(
      <template><LatticeGrid @table={{table}} @label="Orders" @rowHeight={{ROW_H}} /></template>,
    )
    const grid = orders()
    await grid.cell(0, 'c0').focus()
    await grid.pressFocused('End', { ctrlKey: true })
    assert.strictEqual(await grid.focusedPart(), 'cell 9999 c3', 'Ctrl+End')
    await grid.cell(9999, 'c3').text().should.equal('9999:3')
    const inView = async () => {
      const view = await grid.viewBounds()
      const cell = await grid.cell(9999, 'c3').self.boundingBox()
      return cell.y + cell.height <= view.y + view.height + 1
    }
    // The last row is in view.
    await until(inView, { message: 'the last row in view' })
    await grid.pressFocused('Home', { ctrlKey: true })
    assert.strictEqual(await grid.focusedPart(), 'header c0', 'Ctrl+Home')
    // One tab stop.
    await grid.tabStopCount().should.equal(1)
    await a11yAuditChecked()
  })

  test('PageDown and PageUp move by the rows in view', async function (assert) {
    const table = makeTable({ rowCount: 1000, colCount: 2 })
    await render(
      <template><LatticeGrid @table={{table}} @label="Orders" @rowHeight={{ROW_H}} /></template>,
    )
    // 400 px of grid, 32 px of header: 11 whole rows in view.
    const grid = orders()
    await grid.cell(0, 'c0').focus()
    await grid.pressFocused('PageDown')
    assert.strictEqual(await grid.focusedPart(), 'cell 11 c0', 'PageDown')
    await grid.pressFocused('PageUp')
    assert.strictEqual(await grid.focusedPart(), 'cell 0 c0', 'PageUp')
    await a11yAuditChecked()
  })

  test('in RTL, ArrowLeft and ArrowRight swap', async function (assert) {
    const table = makeTable({ rowCount: 10, colCount: 3 })
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Orders" @rowHeight={{ROW_H}} dir="rtl" />
      </template>,
    )
    const grid = orders()
    await grid.cell(0, 'c0').focus()
    await grid.pressFocused('ArrowLeft')
    assert.strictEqual(await grid.focusedPart(), 'cell 0 c1', 'ArrowLeft goes to the inline end')
    await grid.pressFocused('ArrowRight')
    assert.strictEqual(await grid.focusedPart(), 'cell 0 c0', 'ArrowRight goes to the inline start')
    await a11yAuditChecked()
  })

  test('Enter and a double click call @onCellActivate with the row and the column', async function (assert) {
    const table = makeTable({ rowCount: 10, colCount: 3 })
    const calls: string[] = []
    const onActivate = ({ row, column }: { row: GridRow; column: GridColumn }) =>
      calls.push(`${row.id}/${column.id}`)
    await render(
      <template>
        <LatticeGrid
          @table={{table}}
          @label="Orders"
          @rowHeight={{ROW_H}}
          @onCellActivate={{onActivate}}
        />
      </template>,
    )
    const grid = orders()
    await grid.cell(1, 'c1').focus()
    await grid.pressFocused('Enter')
    await grid.cell(2, 'c2').doubleClick()
    assert.deepEqual(calls, ['r1/c1', 'r2/c2'])
    await a11yAuditChecked()
  })
})
