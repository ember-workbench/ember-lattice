// The GridHarness reads for merged cells, the rows of a server model that load or fail, the
// vertical scroll and a header drag. The values come from the templates below, not from the DOM.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, waitUntil } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridRow } from '@ember-lattice/ember'
import { InfiniteRowModel } from '@ember-lattice/data'
import PersonColumns from 'test-app/data/person-columns'
import { KeptModel, peopleSource, serverFeatures } from 'test-app/data/fixtures'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import { SALES, rowFeatures, saleId } from 'test-app/grid/row-fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from '../helpers/until.ts'

module('Test support | GridHarness spans, loads and scroll', function (hooks) {
  setupRenderingTest(hooks)

  test('a cell reads its rowSpan, its colSpan and its size', async function () {
    const spanRows = { spanRows: true }
    const spanCity = { spanColumns: ({ row: r }: { row: GridRow }) => (r.id === 's3' ? 2 : 1) }
    await render(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @label="Sales"
          @rowHeight={{32}}
          as |g|
        >
          <g.Column @id="region" @label="Region" @size={{120}} @columnDef={{spanRows}} />
          <g.Column @id="city" @label="City" @size={{120}} @columnDef={{spanCity}} />
          <g.Column @id="amount" @label="Amount" @size={{100}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Sales', [], 'treegrid')
    await grid.cell(0, 'region').rowSpan().should.equal(3)
    await grid.cell(0, 'region').size().should.eql({ width: 120, height: 96 })
    await grid.cell(0, 'city').rowSpan().should.equal(1)
    await grid.cell(0, 'city').colSpan().should.equal(1)
    await grid.cell(2, 'city').colSpan().should.equal(2)
    await grid.cell(2, 'city').size().should.eql({ width: 220, height: 32 })
    const city = await grid.cell(2, 'city').self.boundingBox()
    await grid.cell(2, 'city').bounds().should.eql(city)
    await grid.rowColumnIds(2).should.eql(['city'])
    await grid.rowColumnIds(3).should.eql(['region', 'city', 'amount'])
    await a11yAuditChecked()
  })

  test('ariaRowCount, cellText, busyRows and isLoading read a server model that loads', async function () {
    const source = peopleSource(100)
    const kept = new KeptModel(InfiniteRowModel.forGrid({ source, blockSize: 50 }))
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{32}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'People')
    await waitUntil(() => source.pending.length > 0)
    await grid.ariaRowCount().should.equal(-1)
    await grid.busyRows().should.include(0)
    await grid.cell(0, 'name').isLoading().should.be.true()
    await grid.cellText(500, 'name').should.be.null()

    source.resolveAll()
    await until(async () => (await grid.cellText(0, 'name')) === 'Person 0')
    await grid.cell(0, 'name').isLoading().should.be.false()
    await grid.busyRows().should.eql([])
    await grid.ariaRowCount().should.equal(101)
    await a11yAuditChecked()
  })

  test('failedRows reads the rows of a block that failed', async function () {
    const source = peopleSource(100)
    source.auto = true
    source.failures = 1
    const kept = new KeptModel(InfiniteRowModel.forGrid({ source, blockSize: 50 }))
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{32}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'People')
    await until(async () => (await grid.failedRows()).length > 0)
    await grid.failedRows().should.include(0)
    kept.model.retryFailed()
    await until(async () => (await grid.cellText(0, 'name')) === 'Person 0')
    await grid.failedRows().should.eql([])
    await a11yAuditChecked()
  })

  test('scrollBlock sets the scrollTop, and scrollTop reads it', async function () {
    const data = demoRows(500)
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeGrid
            @data={{data}}
            @getRowId={{demoRowId}}
            @label="Tall"
            @rowHeight={{32}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{3}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Tall')
    await grid.scrollTop().should.equal(0)
    await grid.scrollBlock(3200)
    await grid.scrollTop().should.equal(3200)
    await grid.renderedRowIndexes().should.include(102)
    await a11yAuditChecked()
  })

  test('dragTo moves a header to the place of another header; dragBy with no real move is a press', async function () {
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
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.header('c0').dragTo('c2')
    await grid.columnIds().should.eql(['c1', 'c2', 'c0'])
    await grid.header('c0').ariaSort().should.equal('none')
    await grid.header('c1').dragBy(1)
    await grid.columnIds().should.eql(['c1', 'c2', 'c0'])
    await grid.header('c1').ariaSort().should.equal('ascending')
    await a11yAuditChecked()
  })
})
