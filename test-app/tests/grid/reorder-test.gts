// LatticeGrid: column reorder by a pointer drag of a header.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import { demoTable } from 'test-app/grid/table-of'

const orders = () => GridHarness.named(ember(), 'Orders')

module('Grid | column reorder', function (hooks) {
  setupRenderingTest(hooks)

  test('a header drag moves the column, and the drag does not sort', async function (assert) {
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
          <DemoColumns @g={{g}} @count={{4}} />
        </LatticeGrid>
      </template>,
    )
    const table = demoTable(host)
    const grid = orders()
    // The drag ends with the click that the browser sends after the press; it must not sort.
    await grid.header('c0').dragTo('c2')
    // The headers are in the new order.
    await grid.columnIds().should.eql(['c1', 'c2', 'c0', 'c3'])
    await grid.header('c0').colIndex().should.equal(3)
    // The cells follow.
    await grid.rowColumnIds(0).should.eql(['c1', 'c2', 'c0', 'c3'])
    assert.deepEqual(table.atoms.sorting.get(), [], 'no sort')

    await grid.header('c3').dragTo('c1')
    // A drag toward the start.
    await grid.columnIds().should.eql(['c3', 'c1', 'c2', 'c0'])
    await a11yAuditChecked()
  })

  test('a press with no move is a click: it sorts', async function () {
    const data = demoRows(5)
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
    await grid.header('c1').dragBy(1)
    await grid.header('c1').sort().should.equal('ascending')
    await grid.columnIds().should.eql(['c0', 'c1', 'c2'])
    await a11yAuditChecked()
  })
})
