// Chart a range: a "Chart range" item in the cell context menu opens a chart of the selected cells.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { tracked } from '@glimmer/tracking'
import {
  cellSelectionFeature,
  constructTable,
  emberReactivityBindings,
  tableFeatures,
} from '@ember-lattice/core'
import type { ColumnDef } from '@ember-lattice/core'
import { LatticeGrid } from '@ember-lattice/ember'
import { GridContextMenu } from '@ember-lattice/ui'
import { RangeChart, rangeChartArgs } from '@ember-lattice/charts'
import type { ChartRangeTable } from '@ember-lattice/charts'
import { ChartHarness, ContextMenuHarness, GridHarness } from '@ember-lattice/test-support'
import { SALES, salesId } from 'test-app/charts/fixtures'
import type { Sales } from 'test-app/charts/fixtures'
import { keepRanges, rangeFeatures } from 'test-app/editing/fixtures'
import { rangeTable } from 'test-app/grid/table-of'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import './solid.css'

const features = tableFeatures({
  coreReactivityFeature: emberReactivityBindings(),
  cellSelectionFeature,
})

function makeTable() {
  const columns: Array<ColumnDef<typeof features, Sales>> = [
    { id: 'month', header: 'Month', accessorKey: 'month' },
    { id: 'sales', header: 'Sales', accessorKey: 'sales' },
    { id: 'cost', header: 'Cost', accessorKey: 'cost' },
  ]
  return constructTable({
    features,
    columns,
    data: SALES,
    getRowId: row => row.month.toLowerCase(),
    autoResetCellSelection: false,
  })
}

module('Charts | chart a range', function (hooks) {
  setupRenderingTest(hooks)

  test('rangeChartArgs: the rows and number columns of a range, a text column on x', function (assert) {
    // The engine form: this test renders nothing, and calls rangeChartArgs on the engine table.
    const table = makeTable()
    const range = { minRowIndex: 1, maxRowIndex: 2, minColumnIndex: 0, maxColumnIndex: 2 }
    assert.deepEqual(rangeChartArgs(table as ChartRangeTable, range), {
      rowIds: ['feb', 'mar'],
      columns: ['sales', 'cost'],
      category: 'month',
    })
    const numbersOnly = { ...range, minColumnIndex: 2 }
    assert.deepEqual(rangeChartArgs(table as ChartRangeTable, numbersOnly), {
      rowIds: ['feb', 'mar'],
      columns: ['cost'],
      category: undefined,
    })
  })

  test('the context menu item opens a chart of the selected range', async function () {
    const host = LatticeGrid.stateHost()
    class Open {
      @tracked value = false
    }
    const open = new Open()
    const show = () => (open.value = true)
    await render(
      <template>
        <div class="solid">
          <LatticeGrid
            @data={{SALES}}
            @getRowId={{salesId}}
            @features={{rangeFeatures}}
            @tableOptions={{keepRanges}}
            @stateHost={{host}}
            @label="Sales"
            @rowHeight={{32}}
          >
            <:columns as |g|>
              <g.Column @id="month" @label="Month" />
              <g.Column @id="sales" @label="Sales" />
              <g.Column @id="cost" @label="Cost" />
            </:columns>
            <:contextMenu as |menu|>
              <GridContextMenu @menu={{menu}}>
                <:export as |m|><m.Item @onSelect={{show}}>Chart range</m.Item></:export>
              </GridContextMenu>
            </:contextMenu>
            <:statusBar as |grid|>
              {{#if open.value}}
                <RangeChart @table={{grid.table}} @type="bar" @label="Chart of the range" />
              {{/if}}
            </:statusBar>
          </LatticeGrid>
        </div>
      </template>,
    )
    rangeTable(host).selectCellRange({
      anchorRowId: 'jan',
      anchorColumnId: 'month',
      focusRowId: 'mar',
      focusColumnId: 'sales',
    })
    await new ContextMenuHarness(ember()).openOn(
      GridHarness.named(ember(), 'Sales').cell(1, 'sales'),
    )
    await createQuery(ember(), [], role('menuitem', { name: 'Chart range' })).click()
    const chart = ChartHarness.named(ember(), 'Chart of the range')
    await chart.caption().should.equal('Chart of the range')
    await chart.xTicks().should.eql(['Jan', 'Feb', 'Mar'])
    // One bar for each row, Sales only.
    await chart.barCount().should.equal(3)
    await a11yAuditChecked()
  })
})
