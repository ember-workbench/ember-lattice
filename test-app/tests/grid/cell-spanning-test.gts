// LatticeGrid: merged cells from the engine cell spanning (ADR 0018). A cell spans rows with
// `aria-rowspan` and columns with `aria-colspan`. A covered cell is not in the grid.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridRow } from '@ember-lattice/ember'
import { SALES, rowFeatures, saleId } from 'test-app/grid/row-fixtures'

// The grid has row groups, so it is a treegrid (contract section 7).
const sales = () => GridHarness.named(ember(), 'Sales', [], 'treegrid')

module('Grid | cell spanning', function (hooks) {
  setupRenderingTest(hooks)

  test('cells merge across rows and columns', async function () {
    // The span options have no <g.Column> arg, so they go in @columnDef.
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
    const grid = sales()
    // East is rows s1 to s3 (rows 0 to 2).
    await grid.cell(0, 'region').rowSpan().should.equal(3)
    await grid.cell(0, 'region').text().should.equal('East')
    // The merged cell is three rows high.
    await grid.cell(0, 'region').size().should.deep.include({ height: 96 })
    // A covered cell is not in the grid.
    await grid.cell(1, 'region').self.should.be.absent()
    await grid.cell(2, 'region').self.should.be.absent()
    // The next cell keeps its column.
    await grid.cell(1, 'city').text().should.equal('Boston')
    const cityAbove = await grid.cell(0, 'city').bounds()
    await grid.cell(1, 'city').bounds().should.deep.include({ x: cityAbove.x })
    // s3 (row 2): City spans City and Amount.
    await grid.cell(2, 'city').colSpan().should.equal(2)
    await grid.cell(2, 'city').text().should.equal('Albany')
    await grid.cell(2, 'city').size().should.deep.include({ width: 220 })
    await grid.cell(2, 'amount').self.should.be.absent()
    // West starts a new run.
    await grid.rowColumnIds(3).should.eql(['region', 'city', 'amount'])
    await grid.cell(3, 'region').rowSpan().should.equal(3)
    await a11yAuditChecked()
  })

  test('a merge of two rows and three columns keeps the next cell in its column', async function () {
    const inMerge = (id: string) => id === 's1' || id === 's2'
    const merge = {
      spanRows: ({ row: r }: { row: GridRow }) => r.id === 's2',
      spanColumns: ({ row: r }: { row: GridRow }) => (inMerge(r.id) ? 3 : 1),
    }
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
          <g.Column @id="region" @label="Region" @size={{100}} @columnDef={{merge}} />
          <g.Column @id="city" @label="City" @size={{100}} />
          <g.Column @id="id" @label="ID" @size={{100}} />
          <g.Column @id="amount" @label="Amount" @size={{100}} />
        </LatticeGrid>
      </template>,
    )
    const grid = sales()
    await grid.cell(0, 'region').rowSpan().should.equal(2)
    await grid.cell(0, 'region').colSpan().should.equal(3)
    // The second row of the merge is covered.
    await grid.cell(1, 'region').self.should.be.absent()
    // The cell after the merge is under the cell above it.
    const above = await grid.cell(0, 'amount').bounds()
    await grid.cell(1, 'amount').bounds().should.deep.include({ x: above.x })
    await a11yAuditChecked()
  })
})
