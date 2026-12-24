// LatticeGrid: the DOM and ARIA of docs/prd/2026-12-01-m2-grid-contract/index.html, section 2.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { until } from '../helpers/until.ts'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { makeTable } from 'test-app/grid/fixtures'
import DemoGrid from 'test-app/grid/demo-grid'

/** The harness finds the grid by its role and its name, so a match proves both. */
const orders = () => GridHarness.named(ember(), 'Orders')

module('Grid | render', function (hooks) {
  setupRenderingTest(hooks)

  test('renders the headers and the rows with the ARIA of a grid', async function () {
    const table = makeTable({ rowCount: 5, colCount: 3 })
    await render(
      <template><LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} /></template>,
    )

    const grid = orders()
    // The data rows; the header row is the one row of the first row group.
    await grid.rowCount().should.equal(5)
    await grid.headerRowCount().should.equal(1)
    await grid.columnCount().should.equal(3)
    // The root has no role and holds the grid, and the overlay is outside role=grid.
    await grid.rootLayout().should.deep.include({
      role: null,
      gridInRoot: true,
      overlayInGrid: false,
      scrollerTabIndex: null,
    })
    await grid.rootLayout().should.not.deep.include({ overlayDirection: null })

    await grid.columnLabels().should.eql(['Column 0', 'Column 1', 'Column 2'])
    await grid.columnIds().should.eql(['c0', 'c1', 'c2'])
    await grid.header('c0').width().should.equal(100)

    // Each data row has its 1-based index after the header row.
    await grid.renderedRowIndexes().should.eql([2, 3, 4, 5, 6])
    await grid.renderedRowIds().should.eql(['r0', 'r1', 'r2', 'r3', 'r4'])
    await grid.cell(1, 'c0').role().should.equal('gridcell')
    await grid.columnTexts('c0').should.eql(['0', '1', '2', '3', '4'])
    await grid.cell(1, 'c1').text().should.equal('1:1')
    await grid.cell(1, 'c2').text().should.equal('1:2')
    // The grid has one tab stop: the first data cell is the active cell.
    await grid.tabStopCount().should.equal(1)
    await grid.activeCell().should.eql({ rowIndex: 0, column: 'c0' })
    await a11yAuditChecked()
  })

  test('the demo: 100k rows, 51 columns, selection, pinning, a group and full cells', async function () {
    await render(<template><DemoGrid /></template>)
    const grid = orders()
    await grid.headerRowCount().should.equal(2)
    await grid.rowCount().should.equal(100000)
    await grid.columnCount().should.equal(51)
    // A full cell renders its component.
    await grid.cell(0, 'c2').text().should.equal('0:2')
    await grid.cell(0, 'c2').contentTags().should.include('span')
    await grid.cell(0, 'c49').isPinned().should.equal('end')
    await a11yAuditChecked()
  })

  test('with no @rowHeight, the rows take the computed --lt-row-height', async function (assert) {
    const table = makeTable({ rowCount: 20, colCount: 2 })
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Orders" style="--lt-row-height: 40px" />
      </template>,
    )
    const grid = orders()
    await until(async () => (await grid.rowOffset(1).catch(() => 0)) === 40, {
      message: 'the second row at 40px',
    })
    assert.dom('.lt-header-row').hasStyle({ height: '40px' })
    await grid.rowHeight(1).should.equal(40)
    await a11yAuditChecked()
  })

  test('the root has the direction of the grid, so the overlay has it too', async function () {
    const table = makeTable({ rowCount: 3, colCount: 2 })
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} dir="rtl" />
      </template>,
    )
    const grid = orders()
    await until(async () => (await grid.rootLayout()).dir !== null, { message: 'the dir' })
    await grid.rootLayout().should.deep.include({ dir: 'rtl', overlayDirection: 'rtl' })
    await a11yAuditChecked()
  })

  test('an LTR grid in an RTL page keeps LTR on the root', async function () {
    const table = makeTable({ rowCount: 3, colCount: 2 })
    await render(
      <template>
        <div dir="rtl">
          <LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} dir="ltr" />
        </div>
      </template>,
    )
    const grid = orders()
    await until(async () => (await grid.rootLayout()).dir !== null, { message: 'the dir' })
    await grid.rootLayout().should.deep.include({ dir: 'ltr', overlayDirection: 'ltr' })
    await a11yAuditChecked()
  })

  test('an empty table renders the headers and one tab stop', async function () {
    const table = makeTable({ rowCount: 0, colCount: 3 })
    await render(
      <template><LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} /></template>,
    )
    const grid = orders()
    await grid.rowCount().should.equal(0)
    await grid.renderedRowIndexes().should.eql([])
    await grid.tabStopCount().should.equal(1)
    await grid.header('c0').isActive().should.be.true()
    await a11yAuditChecked()
  })
})
