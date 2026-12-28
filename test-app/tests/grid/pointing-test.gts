// LatticeGrid `@pointing` (ADR 0012, amendment 2): a press on a cell goes to the hook before the
// grid saves, selects or moves the focus. The sheet uses it to put refs in an open formula.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridCellRef, GridPointing } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import ItemColumns from 'test-app/editing/item-columns'
import { EditableItems, itemId, keepRanges, rangeFeatures } from 'test-app/editing/fixtures'

class Hook implements GridPointing {
  on = true
  log: string[] = []
  press = (cell: GridCellRef | null) => {
    this.log.push(`press ${cell ? `${cell.rowId} ${cell.columnId}` : 'null'}`)
    return this.on
  }
  move = (cell: GridCellRef) => void this.log.push(`move ${cell.rowId} ${cell.columnId}`)
  end = () => void this.log.push('end')
  holds = (target: EventTarget | null) => target instanceof Element && target.id === 'held'
}

/** A mouse event as the browser sends it. False: the grid kept the default action from it. */
const mouse = (target: Element, type: string, init: MouseEventInit = {}) =>
  target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }))

const cellOf = (row: number, column: string) =>
  document.querySelector(`.lt-body [aria-rowindex="${row + 2}"] > [data-column-id="${column}"]`)!

module('Grid | pointing', function (hooks) {
  setupRenderingTest(hooks)

  async function setup() {
    const items = new EditableItems()
    const editing = new EditController({ onCellEdit: items.onCellEdit })
    const hook = new Hook()
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @getRowId={{itemId}}
          @label="Items"
          @rowHeight={{32}}
          @editing={{editing}}
          @stopEditingWhenCellsLoseFocus={{true}}
          @pointing={{hook}}
          as |g|
        ><ItemColumns @g={{g}} /></LatticeGrid>
        <input id="held" aria-label="Held" />
        <input id="other" aria-label="Other" />
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Items')
    await grid.cell(0, 'name').focus()
    await grid.cell(0, 'name').press('Enter')
    return { grid, editing, hook }
  }

  test('a press that the hook takes does not save, select, move the focus or open an editor', async function (assert) {
    const { editing, hook } = await setup()
    const focus = document.activeElement
    const active = editing.active
    const target = cellOf(2, 'name')
    assert.false(mouse(target, 'mousedown'), 'the focus and the caret stay')
    mouse(cellOf(3, 'name'), 'mouseover', { buttons: 1 })
    mouse(document.body, 'mouseup')
    mouse(cellOf(4, 'name'), 'mouseover')
    mouse(target, 'click')
    mouse(target, 'dblclick')
    await settled()
    assert.strictEqual(hook.log.length, 3, hook.log.join(', '))
    assert.true(hook.log[0]?.startsWith('press '))
    assert.true(hook.log[1]?.startsWith('move '))
    assert.strictEqual(hook.log[2], 'end')
    assert.strictEqual(editing.active, active, 'the edit stays open')
    assert.strictEqual(document.activeElement, focus)
    assert.strictEqual(document.querySelectorAll('.lt-cell[aria-selected="true"]').length, 1)
    await a11yAuditChecked()
  })

  test('a header and the fill handle give no cell, and a drag that lost its release ends', async function (assert) {
    const { hook } = await setup()
    mouse(document.querySelector('.lt-header-cell')!, 'mousedown')
    mouse(document.body, 'mouseup')
    assert.deepEqual(hook.log, ['press null', 'end'])
    hook.log = []
    const handle = document.querySelector('.lt-fill-handle')!
    const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    handle.dispatchEvent(down)
    assert.true(down.defaultPrevented)
    assert.deepEqual(hook.log, ['press null'])
    hook.log = []
    mouse(cellOf(1, 'name'), 'mousedown')
    // The button went up outside the window: the next move has no button.
    mouse(cellOf(2, 'name'), 'mouseover', { buttons: 0 })
    mouse(cellOf(3, 'name'), 'mouseover', { buttons: 1 })
    assert.strictEqual(hook.log.length, 2)
    assert.strictEqual(hook.log[1], 'end')
    await a11yAuditChecked()
  })

  test('a press that the hook does not take saves, as before', async function (assert) {
    const { editing, hook } = await setup()
    hook.on = false
    assert.true(mouse(cellOf(2, 'name'), 'mousedown'))
    await settled()
    assert.strictEqual(editing.active, null, 'the edit is saved')
    await a11yAuditChecked()
  })

  test('a press and a focus on an element that the hook holds keep the edit open', async function (assert) {
    const { editing } = await setup()
    const go = async (id: string) => {
      const el = document.getElementById(id)!
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }))
      el.focus()
      await settled()
    }
    await go('held')
    assert.notStrictEqual(editing.active, null, 'the edit is open')
    await go('other')
    assert.strictEqual(editing.active, null, 'another element saves the edit')
    await a11yAuditChecked()
  })
})
