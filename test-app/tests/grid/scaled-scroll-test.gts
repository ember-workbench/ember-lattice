// LatticeGrid: scaled scroll above the element height cap (ADR 0003).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import {
  find,
  findAll,
  focus,
  render,
  scrollTo,
  triggerEvent,
  triggerKeyEvent,
  waitUntil,
} from '@ember/test-helpers'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { SAFE_MAX } from '@ember-lattice/virtual'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'

const ROW_H = 32
const COUNT = 1_000_000
const SCROLLER = '.lt-scroller'
const dataRows = () =>
  findAll('.lt-body .lt-row:not([data-held])')
    .map(r => Number(r.getAttribute('aria-rowindex')) - 2)
    .sort((a, b) => a - b)
const inView = (el: Element) => {
  const box = find(SCROLLER)!.getBoundingClientRect()
  const rect = el.getBoundingClientRect()
  return rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1
}

module('Grid | scaled scroll', function (hooks) {
  setupRenderingTest(hooks)

  test('1M rows: the sizer stays under the cap, and a scroll maps to the virtual rows', async function (assert) {
    const data = demoRows(COUNT)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{ROW_H}}
          @overscan={{2}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    assert.dom('.lt-grid').hasAria('rowcount', String(COUNT + 1))
    const sizer = find('.lt-sizer') as HTMLElement
    assert.true(sizer.offsetHeight <= SAFE_MAX, `the sizer is ${sizer.offsetHeight} px`)

    // Half of the real range is half of the virtual range.
    const scroller = find(SCROLLER)!
    const realMax = scroller.scrollHeight - scroller.clientHeight
    await scrollTo(SCROLLER, 0, realMax / 2)
    const rows = dataRows()
    const middle = COUNT / 2
    assert.true(
      rows.some(r => Math.abs(r - middle) < 20),
      `the rows near the middle are rendered (${rows[0]} to ${rows[rows.length - 1]})`,
    )
    const first = find(`.lt-row[aria-rowindex="${rows[3]! + 2}"]`)!
    assert.true(inView(first), 'the rendered rows are in view')
    await a11yAuditChecked()
  })

  test('1M rows: one wheel step moves the rows by the step in virtual px', async function (assert) {
    const data = demoRows(COUNT)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{ROW_H}}
          @overscan={{0}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    await triggerEvent(SCROLLER, 'wheel', { deltaY: 10 * ROW_H, deltaMode: 0 })
    // 320 virtual px: row 9 is under the sticky header, row 10 is the first row in full view.
    await waitUntil(() => dataRows()[0]! >= 9)
    assert.strictEqual(dataRows()[0], 9, 'the range starts at row 9, not at 9 times the ratio')
    assert.true(find(SCROLLER)!.scrollTop < 320, 'the real offset is scaled down')
    await a11yAuditChecked()
  })

  test('1M rows: Ctrl+End shows the last row', async function (assert) {
    const data = demoRows(COUNT)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    await focus('.lt-row[aria-rowindex="2"] > [aria-colindex="1"]')
    await triggerKeyEvent(document.activeElement!, 'keydown', 'End', { ctrlKey: true })
    const last = `.lt-row[aria-rowindex="${COUNT + 1}"]`
    await waitUntil(() => find(SCROLLER)!.scrollTop > 0 && findAll(SCROLLER).length > 0)
    await waitUntil(() => dataRows().includes(COUNT - 2))
    assert.dom(document.activeElement).hasText(`${COUNT - 1}:2`)
    assert.true(inView(find(last)!), 'the last row is in view')
    assert.strictEqual(findAll(last).length, 1, 'the last row renders once')
    await a11yAuditChecked()
  })

  test('1M rows with row sizes: Ctrl+End shows the last row, and a sized row near the end has its height', async function (assert) {
    const data = demoRows(COUNT)
    const sizes = { r1: 60, [`r${COUNT - 2}`]: 80 }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{ROW_H}}
          @rowSizes={{sizes}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const sizer = find('.lt-sizer') as HTMLElement
    assert.true(sizer.offsetHeight <= SAFE_MAX, `the sizer is ${sizer.offsetHeight} px`)
    await focus('.lt-row[aria-rowindex="2"] > [aria-colindex="1"]')
    await triggerKeyEvent(document.activeElement!, 'keydown', 'End', { ctrlKey: true })
    const last = `.lt-row[aria-rowindex="${COUNT + 1}"]`
    await waitUntil(() => dataRows().includes(COUNT - 2))
    assert.true(inView(find(last)!), 'the last row is in view')
    const sized = find(`.lt-row[aria-rowindex="${COUNT}"]`) as HTMLElement
    assert.strictEqual(sized.offsetHeight, 80, 'the sized row near the end is 80 px')
    const scroller = find(SCROLLER)!.getBoundingClientRect()
    const end = find(last)!.getBoundingClientRect()
    assert.true(Math.abs(end.bottom - scroller.bottom) < 2, 'the last row ends the view')
    await a11yAuditChecked()
  })
})
