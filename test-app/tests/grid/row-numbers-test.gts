// LatticeGrid: the row number column (ADR 0018). It shows the display position of each row and
// is pinned at the inline start.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'

module('Grid | row numbers', function (hooks) {
  setupRenderingTest(hooks)

  test('the row number column shows the display position and is pinned at the start', async function () {
    const data = demoRows(100)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} @rowNumbers={{true}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Orders')
    // The first column is the row number column, pinned at the start.
    const numbers = (await grid.columnIds())[0]!
    await grid.header('Row').isPinned.should.equal('start')
    await grid.cell(0, numbers).text.should.equal('1')
    await grid.cell(0, numbers).isPinned.should.equal('start')
    await grid.cell(1, numbers).text.should.equal('2')

    // A sort changes the rows, not the numbers.
    const header = grid.header('Column 0')
    await header.toggleSort()
    // A number column can sort descending first.
    if ((await header.sort()) !== 'descending') await header.toggleSort()
    // Sorted descending.
    await grid.cell(0, 'c0').text.should.equal('99')
    await grid.cell(0, numbers).text.should.equal('1')

    await grid.scrollToRow(50)
    await grid.cell(50, numbers).text.should.equal('51')
    await a11yAuditChecked()
  })
})
