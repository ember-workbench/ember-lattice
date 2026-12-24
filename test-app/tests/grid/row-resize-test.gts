// LatticeGrid: fixed heights for some rows (`@rowSizes`), and row resize on the row header.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, focus, render, scrollTo, triggerEvent, triggerKeyEvent } from '@ember/test-helpers'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import SaleColumns from 'test-app/grid/sale-columns'
import { manySales, rowFeatures, saleId } from 'test-app/grid/row-fixtures'

const row = (ariaRow: number) => `.lt-row[aria-rowindex="${ariaRow}"]`
const HANDLE = `${row(3)} .lt-row-resize-handle`

/** The top and the bottom of a row in CSS px from the scroller top. */
function box(aria: number) {
  const scroller = find('.lt-scroller') as HTMLElement
  const scale = scroller.getBoundingClientRect().height / scroller.offsetHeight
  const rect = find(row(aria))!.getBoundingClientRect()
  const origin = scroller.getBoundingClientRect().top
  return { top: (rect.top - origin) / scale, bottom: (rect.bottom - origin) / scale }
}

const near = (a: number, b: number) => Math.abs(a - b) < 1

module('Grid | row sizes', function (hooks) {
  setupRenderingTest(hooks)

  test('@rowSizes gives a row its own height, and the rows after it move down', async function (assert) {
    const data = demoRows(20)
    const sizes = { r1: 60 }
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeGrid
            @data={{data}}
            @getRowId={{demoRowId}}
            @label="Orders"
            @rowHeight={{32}}
            @rowSizes={{sizes}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{2}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    assert.true(near(box(2).bottom - box(2).top, 32), 'r0 has the row height')
    assert.true(near(box(3).bottom - box(3).top, 60), `r1 is 60 px (${box(3).bottom - box(3).top})`)
    assert.true(near(box(4).top, 32 + 32 + 60), `r2 starts under r1 (${box(4).top})`)
    assert.dom('.lt-sizer').hasStyle({ height: `${19 * 32 + 60 + 32}px` })
    await a11yAuditChecked()
  })

  test('pinned rows with a size keep their places at the top and the bottom', async function (assert) {
    const sales = manySales(1, 50)
    const pinned = { rowPinning: { top: ['s0-3', 's0-5'], bottom: ['s0-7', 's0-8'] } }
    const sizes = { 's0-3': 50, 's0-8': 60 }
    await render(
      <template>
        <LatticeGrid
          @data={{sales}}
          @getRowId={{saleId}}
          @features={{rowFeatures}}
          @initialState={{pinned}}
          @label="Sales"
          @rowHeight={{32}}
          @rowSizes={{sizes}}
          as |g|
        >
          <SaleColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const scroller = find('.lt-scroller') as HTMLElement
    await scrollTo(scroller, 0, 20 * 32)
    const viewEnd = scroller.clientHeight
    assert.true(near(box(2).top, 32), `the first top row is under the header (${box(2).top})`)
    assert.true(near(box(3).top, 32 + 50), `the second top row is under the first (${box(3).top})`)
    assert.true(
      near(box(51).bottom, viewEnd),
      `the last bottom row ends the view (${box(51).bottom})`,
    )
    assert.true(
      near(box(50).bottom, viewEnd - 60),
      `the other bottom row is above it (${box(50).bottom})`,
    )
    await a11yAuditChecked()
  })

  test('the row header has a separator: a drag, the keys and a double click call @onRowResize', async function (assert) {
    const data = demoRows(20)
    const calls: string[] = []
    const onRowResize = (rowId: string, size: number, phase: string) =>
      calls.push(`${rowId} ${size} ${phase}`)
    await render(
      <template>
        <div style="block-size: 400px">
          <LatticeGrid
            @data={{data}}
            @getRowId={{demoRowId}}
            @label="Orders"
            @rowHeight={{32}}
            @onRowResize={{onRowResize}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{2}} @rowNumbers={{true}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    assert
      .dom(HANDLE)
      .hasAttribute('role', 'separator')
      .hasAria('orientation', 'horizontal')
      .hasAria('valuenow', '32')
      .hasAria('label', 'Resize row 2')
    const ratio =
      box(3).bottom - box(3).top > 0 ? find(row(3))!.getBoundingClientRect().height / 32 : 1
    const y = find(HANDLE)!.getBoundingClientRect().top
    await triggerEvent(HANDLE, 'pointerdown', { pointerId: 1, button: 0, clientY: y })
    await triggerEvent(document, 'pointermove', { pointerId: 1, clientY: y + 10 * ratio })
    assert.true(
      near(box(3).bottom - box(3).top, 42),
      'the row shows the new height during the drag',
    )
    await triggerEvent(document, 'pointermove', { pointerId: 1, clientY: y + 28 * ratio })
    await triggerEvent(document, 'pointerup', { pointerId: 1, clientY: y + 28 * ratio })
    assert.deepEqual(calls, ['r1 42 move', 'r1 60 move', 'r1 60 end'])
    calls.length = 0
    await focus(HANDLE)
    await triggerKeyEvent(HANDLE, 'keydown', 'ArrowUp')
    await triggerEvent(HANDLE, 'dblclick')
    assert.deepEqual(
      calls,
      ['r1 22 end', 'r1 32 end'],
      'a key step, and a double click goes back to the row height',
    )
    await a11yAuditChecked()
  })
})
