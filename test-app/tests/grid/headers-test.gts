// LatticeGrid: column visibility and header groups.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, rerender } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import { demoTable } from 'test-app/grid/table-of'

const orders = () => GridHarness.named(ember(), 'Orders')

module('Grid | headers', function (hooks) {
  setupRenderingTest(hooks)

  test('a hidden column is not rendered and not counted', async function (assert) {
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
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const table = demoTable(host)
    table.setColumnVisibility({ c1: false })
    await rerender()
    const grid = orders()
    await grid.columnIds().should.eql(['c0', 'c2'])
    await grid.columnCount().should.equal(2)
    assert.strictEqual(await grid.cell(0, 'c1').self.count(), 0, 'no cell of c1')
    await grid.renderedColumnIndexes(0).should.eql([1, 2])
    await grid.cell(0, 'c2').text().should.equal('0:2')
    table.setColumnVisibility({})
    await rerender()
    // The column comes back.
    await grid.columnIds().should.eql(['c0', 'c1', 'c2'])
    await a11yAuditChecked()
  })

  test('header groups give one header row each, and a group header has aria-colspan', async function (assert) {
    const data = demoRows(5)
    const groups = [{ header: 'Group A', size: 2 }]
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{4}} @groups={{groups}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    // Two header rows; the data rows come after them.
    await grid.headerRowCount().should.equal(2)
    await grid.rowCount().should.equal(5)
    // The columns with no group have a spacer, not an empty header.
    await grid.groupHeaderLabels().should.eql(['Group A'])
    const group = grid.header('Group A')
    await group.colSpan().should.equal(2)
    await group.colIndex().should.equal(1)
    await group.width().should.equal(200)
    await grid.columnIds().should.eql(['c0', 'c1', 'c2', 'c3'])
    await grid.renderedRowIds().should.include('r0')
    await grid.renderedRowIndexes().should.include(3)
    const groupBox = await group.self.boundingBox()
    const leafBox = await grid.header('c0').self.boundingBox()
    assert.true(
      Math.abs(groupBox.y + groupBox.height - leafBox.y) < 1,
      'the leaf header row is under the group row',
    )
    await a11yAuditChecked()
  })
})
