// LatticeGrid: client row groups and tree data from the engine (ADR 0018). The grid is a treegrid
// with the same group DOM as server groups (contract section 7).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, findAll, render, scrollTo } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import SaleColumns from 'test-app/grid/sale-columns'
import {
  SALES,
  TREE,
  manySales,
  rowFeatures,
  saleId,
  treeOptions,
} from 'test-app/grid/row-fixtures'

const row = (ariaRow: number) => `.lt-row[aria-rowindex="${ariaRow}"]`
/** The grid is a treegrid: the harness finds it by that role. */
const treegrid = (label: string) => GridHarness.named(ember(), label, [], 'treegrid')

module('Grid | client row groups', function (hooks) {
  setupRenderingTest(hooks)

  test('group rows have a level, a toggle, a label and the aggregates', async function () {
    const byRegion = { grouping: ['region'] }
    await render(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @initialState={{byRegion}}
          @label="Sales"
          @rowHeight={{32}}
          as |g|
        >
          <SaleColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = treegrid('Sales')
    await grid.rowCount().should.equal(2)
    await grid.cell(0, 'region').level().should.equal(1)
    await grid.cell(0, 'region').isExpandable().should.be.true()
    await grid.cell(0, 'region').isExpanded().should.be.false()
    await grid.cell(0, 'region').toggleLabel().should.equal('Expand')
    await grid.cell(0, 'region').groupLabel().should.equal('East (3)')
    // The group row shows the sum.
    await grid.cell(0, 'amount').text().should.equal('60')
    await grid.cell(1, 'region').groupLabel().should.equal('West (3)')
    await grid.cell(1, 'amount').text().should.equal('150')

    await grid.cell(0, 'region').toggleGroup()
    await grid.rowCount().should.equal(5)
    await grid.cell(0, 'region').isExpanded().should.be.true()
    await grid.cell(1, 'region').level().should.equal(2)
    await grid.cell(1, 'region').isExpandable().should.be.false()
    await grid.cell(1, 'city').text().should.equal('Boston')
    await grid.cell(4, 'region').groupLabel().should.equal('West (3)')
    await a11yAuditChecked()
  })

  test('Enter on a group row toggles it', async function () {
    const byRegion = { grouping: ['region'] }
    await render(
      <template>
        <LatticeGrid
          @data={{SALES}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @initialState={{byRegion}}
          @label="Sales"
          @rowHeight={{32}}
          as |g|
        >
          <SaleColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = treegrid('Sales')
    await grid.cell(1, 'city').focus()
    await grid.cell(1, 'city').press('Enter')
    // West opens.
    await grid.cell(1, 'city').isExpanded().should.be.true()
    await grid.rowCount().should.equal(5)
    await grid.cell(1, 'city').press('Enter')
    // West closes.
    await grid.cell(1, 'city').isExpanded().should.be.false()
    await a11yAuditChecked()
  })

  test('tree data: parent rows have a toggle and the value, leaf rows a level only', async function () {
    await render(
      <template>
        <LatticeGrid
          @data={{TREE}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @tableOptions={{treeOptions}}
          @label="Folders"
          @rowHeight={{32}}
          as |g|
        >
          <SaleColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = treegrid('Folders')
    await grid.rowCount().should.equal(2)
    await grid.cell(0, 'region').level().should.equal(1)
    await grid.cell(0, 'region').isExpanded().should.be.false()
    await grid.cell(0, 'region').toggleLabel().should.not.be.null()
    // A tree row shows its value, not a group label.
    await grid.cell(0, 'region').text().should.equal('Root A')
    await grid.cell(1, 'region').level().should.equal(1)
    await grid.cell(1, 'region').isExpandable().should.be.false()
    await grid.cell(1, 'region').toggleLabel().should.be.null()

    await grid.cell(0, 'region').toggleGroup()
    await grid.cell(1, 'region').level().should.equal(2)
    await grid.cell(1, 'region').isExpandable().should.be.true()
    await grid.cell(1, 'region').isExpanded().should.be.false()
    await grid.cell(1, 'region').text().should.equal('Child A1')
    await grid.cell(1, 'region').focus()
    await grid.cell(1, 'region').press('Enter')
    await grid.cell(2, 'region').level().should.equal(3)
    await grid.cell(2, 'region').text().should.equal('Leaf')
    await grid.renderedRowIndexes().should.have.length(5)
    // A tree row is not aggregated.
    await grid.cell(1, 'amount').text().should.equal('2')
    await a11yAuditChecked()
  })

  test('sticky group rows: the open group row stays at the top while its rows scroll', async function (assert) {
    // 5 regions of 20 rows, all open: Region 1 is row index 21, its rows are 22 to 41.
    const sales = manySales(5, 20)
    const open = { grouping: ['region'], expanded: true }
    await render(
      <template>
        <LatticeGrid
          @data={{sales}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @initialState={{open}}
          @label="Sales"
          @rowHeight={{32}}
          as |g|
        >
          <SaleColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const scroller = find('.lt-scroller') as HTMLElement
    // The test container can scale the page: compare in CSS px.
    const scale = scroller.getBoundingClientRect().height / scroller.offsetHeight
    const top = () => scroller.getBoundingClientRect().top / scale + 32
    const groupTop = () => find(row(23))!.getBoundingClientRect().top / scale

    await scrollTo(scroller, 0, 25 * 32)
    assert.strictEqual(findAll(row(23)).length, 1, 'one element for the group row')
    await treegrid('Sales').cell(21, 'region').groupLabel().should.equal('Region 1 (20)')
    assert.dom(row(23)).hasAttribute('data-sticky')
    assert.true(
      Math.abs(groupTop() - top()) < 1,
      `the group row is under the header (${groupTop() - top()})`,
    )

    await scrollTo(scroller, 0, 41 * 32 + 16)
    assert.true(
      Math.abs(groupTop() - (top() - 16)) < 1,
      `the end of the group pushes the group row up (${groupTop() - top()})`,
    )

    await scrollTo(scroller, 0, 10 * 32)
    assert.true(
      Math.abs(groupTop() - (top() + 11 * 32)) < 1,
      `above the view top, the row is in its place (${groupTop() - top()})`,
    )
    await a11yAuditChecked()
  })
})
