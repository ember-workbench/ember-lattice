// LatticeGrid: full-width rows, master/detail rows and measured row heights (ADR 0018).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { createQuery, role } from '@harnessed-ts/core'
import { GridHarness } from '@ember-lattice/test-support'
import Component from '@glimmer/component'
import type { TOC } from '@ember/component/template-only'
import { htmlSafe } from '@ember/template'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridRow, LatticeCellSignature } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'

const orders = () => GridHarness.named(ember(), 'Orders')

const Banner: TOC<{ Args: { row: GridRow } }> = <template>
  <strong class="banner">Banner {{@row.id}}</strong>
</template>

const Detail: TOC<{ Args: { row: GridRow } }> = <template>
  <div class="detail" style="block-size: 120px">Detail of {{@row.id}}</div>
</template>

class NestedDetail extends Component<{ Args: { row: GridRow } }> {
  lines = demoRows(3)
  <template>
    <div style="block-size: 160px">
      <LatticeGrid
        @data={{this.lines}}
        @getRowId={{demoRowId}}
        @label="Lines of {{@row.id}}"
        @rowHeight={{32}}
        as |g|
      >
        <DemoColumns @g={{g}} @count={{2}} />
      </LatticeGrid>
    </div>
  </template>
}

/** A cell that is 20px high on even rows and 64px high on odd rows. */
class TallCell extends Component<LatticeCellSignature> {
  get style() {
    return htmlSafe(`display: block; block-size: ${this.args.row.index % 2 ? 64 : 20}px`)
  }
  <template>
    <span class="tall" style={{this.style}}>{{@row.index}}</span>
  </template>
}

const isBanner = (r: GridRow) => r.id === 'r2'

module('Grid | full-width and detail rows', function (hooks) {
  setupRenderingTest(hooks)

  test('a full-width row has one cell across all columns', async function (assert) {
    const data = demoRows(10)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          @isFullWidthRow={{isBanner}}
          @fullWidthRow={{Banner}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    // One cell across the three columns.
    const cells = (await grid.rowInfo(2)).cells
    assert.strictEqual(cells.length, 1, 'one cell')
    assert.deepEqual(
      { colIndex: cells[0]?.colIndex, colSpan: cells[0]?.colSpan, text: cells[0]?.text },
      { colIndex: 1, colSpan: 3, text: 'Banner r2' },
    )
    await grid.cell(1, 'c1').focus()
    await grid.cell(1, 'c1').press('ArrowDown')
    // The arrow keys reach the row.
    assert.true((await grid.rowInfo(2)).cells[0]?.focused, 'the arrow keys reach the row')
    await grid.pressFocused('ArrowDown')
    // And leave it.
    await grid.cell(3, 'c0').isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('master/detail: the toggle shows a detail row of measured height under the row', async function (assert) {
    const data = demoRows(10)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          @detailRow={{Detail}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    const master = grid.cell(1, 'c0')
    await master.isToggleExpanded().should.be.false()
    await master.toggleLabel().should.equal('Details')
    await grid.rowCount().should.equal(10)
    await master.toggleGroup()
    await master.isToggleExpanded().should.be.true()
    await grid.rowCount().should.equal(11)
    // The detail row is the next row: one cell across the two columns.
    const detail = await grid.rowInfo(2)
    assert.true(detail.detail, 'a detail row')
    assert.deepEqual(
      detail.cells.map(c => [c.colSpan, c.text]),
      [[2, 'Detail of r1']],
    )
    // The next row follows the detail row.
    await grid.cell(3, 'c0').text().should.equal('2')
    const gap = (await grid.rowOffset(3)) - (await grid.rowOffset(2))
    assert.true(gap >= 120, `the detail row has its measured height (${gap})`)
    await master.toggleGroup()
    await grid.rowCount().should.equal(10)
    await grid.cell(2, 'c0').text().should.equal('2')
    await a11yAuditChecked()
  })

  test('a nested grid in a detail row keeps its own keys and focus', async function (assert) {
    const data = demoRows(5)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          @detailRow={{NestedDetail}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    await grid.cell(0, 'c0').toggleGroup()
    assert.strictEqual(await createQuery(ember(), [], role('grid')).count(), 2)
    const inner = GridHarness.named(ember(), 'Lines of r0')
    await inner.cell(0, 'c0').focus()
    await inner.cell(0, 'c0').press('ArrowDown')
    // The inner grid moves its own active cell.
    await inner.cell(1, 'c0').isFocused().should.be.true()
    // The outer active cell stays.
    await grid.activeCell().should.eql({ rowIndex: 0, column: 'c0' })
    await a11yAuditChecked()
  })

  test('auto row height: each row has the height of its content', async function (assert) {
    const data = demoRows(20)
    const columnArgs = { 1: { cell: TallCell } }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight="auto"
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    const odd = await grid.rowHeight(1)
    assert.true(odd >= 64, `an odd row is tall (${odd})`)
    const even = await grid.rowHeight(0)
    assert.true(even < 64, `an even row is short (${even})`)
    const step = (await grid.rowOffset(2)) - (await grid.rowOffset(1))
    assert.true(Math.abs(step - odd) < 1, `the next row starts after it (${step})`)
    // The theme wraps the text of a measured row by this attribute, not by the style attribute,
    // which the grid writes on each scroll.
    await grid.rowInfo(0).should.deep.include({ measured: true })
    await grid.cell(0, 'c0').style('text-wrap-mode').should.equal('wrap')
    await a11yAuditChecked()
  })

  test('a row of a fixed height has no data-measured, and its text does not wrap', async function () {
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
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    await grid.rowInfo(0).should.deep.include({ measured: false })
    await grid.cell(0, 'c0').style('text-wrap-mode').should.equal('nowrap')
    await a11yAuditChecked()
  })
})
