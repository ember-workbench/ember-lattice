// LatticeGrid: row drag (ADR 0018). A drag handle moves a row with the pointer, Alt+ArrowUp and
// Alt+ArrowDown move it with the keyboard, and a drop on another grid gives the row to it.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, focus, render, triggerKeyEvent } from '@ember/test-helpers'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridRowDrop, GridRowMove } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'

const row = (label: string, ariaRow: number) =>
  `[aria-label="${label}"] .lt-body .lt-row[aria-rowindex="${ariaRow}"]`
const cell = (label: string, ariaRow: number, col: number) =>
  `${row(label, ariaRow)} > [aria-colindex="${col}"]`

/** Drags the handle of a row to the middle of another row: pointerdown, pointermove, pointerup. */
function drag(handle: string, target: string) {
  const from = find(handle)!.getBoundingClientRect()
  const to = find(target)!.getBoundingClientRect()
  const init = { bubbles: true, cancelable: true, pointerId: 3, pointerType: 'mouse', button: 0 }
  const at = (box: DOMRect) => ({ clientX: box.left + 5, clientY: box.top + box.height / 2 })
  find(handle)!.dispatchEvent(new PointerEvent('pointerdown', { ...init, ...at(from), buttons: 1 }))
  document.dispatchEvent(new PointerEvent('pointermove', { ...init, ...at(to), buttons: 1 }))
  document.dispatchEvent(new PointerEvent('pointerup', { ...init, ...at(to), buttons: 0 }))
}

module('Grid | row drag', function (hooks) {
  setupRenderingTest(hooks)

  test('the pointer and Alt+arrows move a row, with an announcement', async function (assert) {
    const data = demoRows(10)
    const columnArgs = { 0: { rowDrag: true } }
    const moves: GridRowMove[] = []
    const onMove = (move: GridRowMove) => moves.push(move)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          @onRowMove={{onMove}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const handle = `${cell('Orders', 3, 1)} .lt-row-drag-handle`
    assert.dom(handle).hasAria('hidden', 'true')
    drag(handle, row('Orders', 6))
    assert.strictEqual(moves.length, 1)
    assert.strictEqual(moves[0]?.row.id, 'r1')
    assert.strictEqual(moves[0]?.fromIndex, 1)
    assert.strictEqual(moves[0]?.toIndex, 4)

    await focus(cell('Orders', 4, 2))
    await triggerKeyEvent(cell('Orders', 4, 2), 'keydown', 'ArrowDown', { altKey: true })
    assert.deepEqual(
      { id: moves[1]?.row.id, from: moves[1]?.fromIndex, to: moves[1]?.toIndex },
      { id: 'r2', from: 2, to: 3 },
    )
    assert.dom('[data-live="message"]').hasText('Moved row 3 to row 4')
    assert
      .dom(cell('Orders', 5, 2))
      .hasAttribute('tabindex', '0', 'the active cell follows the row')
    await triggerKeyEvent(cell('Orders', 5, 2), 'keydown', 'ArrowUp', { altKey: true })
    assert.strictEqual(moves[2]?.toIndex, 2)
    await a11yAuditChecked()
  })

  test('a drop on another grid gives the row to that grid', async function (assert) {
    const left = demoRows(5)
    const leftArgs = { 0: { rowDrag: true } }
    const right = demoRows(5)
    const drops: GridRowDrop[] = []
    const onDrop = (drop: GridRowDrop) => drops.push(drop)
    const moves: GridRowMove[] = []
    const onMove = (move: GridRowMove) => moves.push(move)
    await render(
      <template>
        <div style="display: flex; block-size: 400px">
          <div style="flex: 1">
            <LatticeGrid
              @data={{left}}
              @getRowId={{demoRowId}}
              @label="Left"
              @rowHeight={{32}}
              @onRowMove={{onMove}}
              as |g|
            >
              <DemoColumns @g={{g}} @count={{2}} @columnArgs={{leftArgs}} />
            </LatticeGrid>
          </div>
          <div style="flex: 1">
            <LatticeGrid
              @data={{right}}
              @getRowId={{demoRowId}}
              @label="Right"
              @rowHeight={{32}}
              @onRowDrop={{onDrop}}
              as |g|
            >
              <DemoColumns @g={{g}} @count={{2}} />
            </LatticeGrid>
          </div>
        </div>
      </template>,
    )
    drag(`${cell('Left', 3, 1)} .lt-row-drag-handle`, row('Right', 4))
    assert.strictEqual(moves.length, 0, 'the source grid does not move the row')
    assert.strictEqual(drops.length, 1)
    assert.strictEqual(drops[0]?.row.id, 'r1')
    assert.strictEqual(drops[0]?.source, 'Left')
    assert.strictEqual(drops[0]?.toIndex, 2)
    await a11yAuditChecked()
  })
})
