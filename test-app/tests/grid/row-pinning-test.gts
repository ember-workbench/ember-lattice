// LatticeGrid: pinned rows from the engine row pinning (ADR 0018). Top rows stay under the header
// and bottom rows stay at the end of the view while the other rows scroll.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, findAll, render, scrollTo, waitUntil } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import SaleColumns from 'test-app/grid/sale-columns'
import { manySales, rowFeatures, saleId } from 'test-app/grid/row-fixtures'

const row = (ariaRow: number) => `.lt-row[aria-rowindex="${ariaRow}"]`

module('Grid | pinned rows', function (hooks) {
  setupRenderingTest(hooks)

  test('top and bottom rows stay in view, outside the scroll range', async function (assert) {
    const sales = manySales(1, 50)
    const pinned = { rowPinning: { top: ['s0-3'], bottom: ['s0-7'] } }
    await render(
      <template>
        <LatticeGrid
          @data={{sales}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @initialState={{pinned}}
          @label="Sales"
          @rowHeight={{32}}
          as |g|
        >
          <SaleColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    // The row features make the grid a treegrid.
    const grid = GridHarness.named(ember(), 'Sales', [], 'treegrid')
    await grid.rowCount().should.equal(50)
    await grid.rowInfo(0).should.deep.include({ pinned: 'top' })
    // The top row comes first.
    await grid.cell(0, 'city').text().should.equal('City 3')
    await grid.cell(1, 'city').text().should.equal('City 0')
    await grid.rowInfo(49).should.deep.include({ pinned: 'bottom' })
    // The bottom row comes last.
    await grid.cell(49, 'city').text().should.equal('City 7')

    const scroller = find('.lt-scroller') as HTMLElement
    const scale = scroller.getBoundingClientRect().height / scroller.offsetHeight
    const box = (aria: number) => {
      const rect = find(row(aria))!.getBoundingClientRect()
      const origin = scroller.getBoundingClientRect().top
      return { top: (rect.top - origin) / scale, bottom: (rect.bottom - origin) / scale }
    }
    const viewEnd = scroller.clientHeight
    assert.true(
      Math.abs(box(51).bottom - viewEnd) < 1,
      `the bottom row ends the view (${box(51).bottom})`,
    )

    await scrollTo(scroller, 0, 20 * 32)
    assert.true(Math.abs(box(2).top - 32) < 1, `the top row is under the header (${box(2).top})`)
    assert.true(Math.abs(box(51).bottom - viewEnd) < 1, 'the bottom row ends the view')
    assert.strictEqual(findAll(row(2)).length, 1)

    // The keys move through the pinned rows in their order.
    await grid.cell(0, 'region').focus()
    await grid.cell(0, 'region').press('ArrowDown')
    await grid.cell(1, 'region').isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('a bottom row stays at the end of the view when the height of the grid changes', async function (assert) {
    const sales = manySales(1, 50)
    const pinned = { rowPinning: { top: [], bottom: ['s0-7'] } }
    await render(
      <template>
        <LatticeGrid
          @data={{sales}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @initialState={{pinned}}
          @label="Sales"
          @rowHeight={{32}}
          as |g|
        >
          <SaleColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const scroller = find('.lt-scroller') as HTMLElement
    const gap = () => {
      const view = scroller.getBoundingClientRect()
      const scale = view.height / scroller.offsetHeight
      const end = view.top + scroller.clientHeight * scale
      return Math.abs(find(row(51))!.getBoundingClientRect().bottom - end)
    }
    assert.true(gap() < 1, `at the first height (${gap()})`)
    const root = find('.lt-grid-root') as HTMLElement
    root.style.blockSize = '250px'
    await waitUntil(() => gap() < 1, { timeoutMessage: 'the row did not follow the height' })
    assert.true(gap() < 1, 'at the new height')
    await a11yAuditChecked()
  })
})
