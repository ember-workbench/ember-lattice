// LatticeGrid: column virtualization, pinned columns and RTL (ADR 0004).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, findAll, focus, render, scrollTo, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'

const SCROLLER = '.lt-scroller'
const rectOf = (el: Element) => el.getBoundingClientRect()
const near = (assert: Assert, actual: number, expected: number, message: string) =>
  assert.true(Math.abs(actual - expected) < 1, `${message} (${actual} vs ${expected})`)
const orders = () => GridHarness.named(ember(), 'Orders')

module('Grid | columns', function (hooks) {
  setupRenderingTest(hooks)

  test('renders only the center columns in view, with spacers that keep the row width', async function (assert) {
    const data = demoRows(20)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{50}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    await grid.columnCount().should.equal(50)
    const before = await grid.renderedColumnIndexes(1)
    assert.true(before.length < 12, `a range of columns is rendered (${before.join(', ')})`)
    assert.strictEqual(before[0], 1)
    assert
      .dom('.lt-body .lt-row[aria-rowindex="3"]')
      .hasStyle({ width: '5000px' }, 'the row is as wide as all columns')

    await grid.scrollInline(2000)
    const after = await grid.renderedColumnIndexes(1)
    assert.true(after.includes(21) && !after.includes(5), `the range moved (${after.join(', ')})`)
    // The header row has the same range.
    await grid.renderedColumnIndexes().should.include(21)
    const spacers = findAll('.lt-body .lt-row[aria-rowindex="3"] > .lt-spacer')
    assert.true(spacers.length >= 1, 'a spacer stands for the columns that are not rendered')
    assert.dom(spacers[0]).hasAria('hidden', 'true')
    await a11yAuditChecked()
  })

  test('the active cell stays in the DOM after a far scroll on both axes: one tab stop', async function (assert) {
    const data = demoRows(10_000)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{50}} />
        </LatticeGrid>
      </template>,
    )
    const cell = find('.lt-row[aria-rowindex="3"] > [aria-colindex="2"]')!
    await focus(cell)
    await scrollTo(SCROLLER, 3000, 5000 * 32)
    const grid = orders()
    // One tab stop.
    await grid.tabStopCount().should.equal(1)
    assert.strictEqual(document.activeElement, cell, 'the active cell keeps DOM focus')
    await grid.pressFocused('ArrowRight')
    await grid.focusedCell().should.eql({ rowIndex: 1, column: 'c2' })
    await a11yAuditChecked()
  })

  test('a column range change does not move the focused cell: no blur, same element', async function (assert) {
    const data = demoRows(20)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{50}} />
        </LatticeGrid>
      </template>,
    )
    // Columns are 100 px. At scrollLeft 350 the range starts at column index 2 (overscan 1),
    // so columns 0 and 1 leave before it: a keyed list then moves the cell of column 2.
    const cell = find('.lt-row[aria-rowindex="3"] > [aria-colindex="3"]')!
    await focus(cell)
    let blurs = 0
    cell.addEventListener('focusout', () => blurs++)
    await scrollTo(SCROLLER, 350, 0)
    const now = await orders().renderedColumnIndexes(1)
    assert.true(!now.includes(1) && !now.includes(2), `the range moved (${now.join(', ')})`)
    assert.strictEqual(blurs, 0, 'the cell did not lose the focus')
    assert.strictEqual(document.activeElement, cell, 'the cell keeps DOM focus')
    await scrollTo(SCROLLER, 2500, 0)
    assert.strictEqual(blurs, 0, 'a far scroll does not move it either')
    assert.strictEqual(document.activeElement, cell)
    await a11yAuditChecked()
  })

  test('a script blur() on the active cell is a real blur: the grid does not take the focus back', async function (assert) {
    const data = demoRows(20)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{5}} />
        </LatticeGrid>
      </template>,
    )
    const cell = find('.lt-row[aria-rowindex="3"] > [aria-colindex="2"]') as HTMLElement
    await focus(cell)
    cell.blur()
    await settled()
    await new Promise(resolve => setTimeout(resolve, 0))
    assert.notStrictEqual(document.activeElement, cell, 'the focus stays out')
    // The cell is still the tab stop.
    await orders().cell(1, 'c1').isActive().should.be.true()
    await a11yAuditChecked()
  })

  test('ArrowRight to a column outside the range scrolls it into view', async function () {
    const data = demoRows(10)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{50}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    await grid.cell(0, 'c0').focus()
    await grid.pressFocused('End')
    await grid.focusedCell().should.eql({ rowIndex: 0, column: 'c49' })
    // The grid scrolled to the last column.
    await grid.scrollLeft().should.be.above(4000)
    await a11yAuditChecked()
  })

  for (const dir of ['ltr', 'rtl'] as const) {
    const sign = dir === 'ltr' ? 1 : -1

    test(`[${dir}] pinned cells stay at the inline-start and inline-end edges after a horizontal scroll`, async function (assert) {
      const data = demoRows(20)
      const initialState = { columnPinning: { start: ['c0', 'c1'], end: ['c42'] } }
      await render(
        <template>
          <LatticeGrid
            @data={{data}}
            @getRowId={{demoRowId}}
            @initialState={{initialState}}
            @label="Orders"
            @rowHeight={{32}}
            dir={{dir}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{43}} />
          </LatticeGrid>
        </template>,
      )
      const grid = orders()
      await grid.header('c0').isPinned().should.equal('start')
      await grid.header('c42').isPinned().should.equal('end')
      await grid.cell(1, 'c1').isPinned().should.equal('start')
      await grid.renderedColumnIndexes(1).should.include(2)
      await scrollTo(SCROLLER, sign * 1500, 0)
      const scroller = find(SCROLLER) as HTMLElement
      const box = rectOf(scroller)
      // Sticky cells hold to the scrollport. A classic vertical scrollbar is on the inline end
      // in LTR and on the left in RTL, so the scrollport ends that far inside the border box.
      const bar = ((scroller.offsetWidth - scroller.clientWidth) * box.width) / scroller.offsetWidth
      for (const row of [find('.lt-header-row')!, find('.lt-row[aria-rowindex="5"]')!]) {
        const first = rectOf(row.querySelector('[aria-colindex="1"]')!)
        const second = rectOf(row.querySelector('[aria-colindex="2"]')!)
        const last = rectOf(row.querySelector('[aria-colindex="43"]')!)
        if (dir === 'ltr') {
          near(assert, first.left, box.left, 'pinned column 1 is at the inline-start edge')
          near(assert, second.left, first.right, 'pinned column 2 is next to column 1')
          near(
            assert,
            last.right,
            box.right - bar,
            'the end-pinned column is at the inline-end edge',
          )
        } else {
          near(assert, first.right, box.right, 'pinned column 1 is at the inline-start edge')
          near(assert, second.right, first.left, 'pinned column 2 is next to column 1')
          near(assert, last.left, box.left + bar, 'the end-pinned column is at the inline-end edge')
        }
      }
      const middle = await grid.renderedColumnIndexes(3)
      assert.false(middle.includes(3), 'the first middle column left the range')
      assert.true(middle.includes(18), `the range follows the scroll (${middle.join(', ')})`)
      await a11yAuditChecked()
    })
  }
})
