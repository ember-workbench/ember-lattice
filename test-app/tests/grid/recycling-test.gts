// LatticeGrid: row virtualization, the hybrid recycling renderer, the held layer and
// `cell.state` (ADR 0002). The recycling contract tests of spike S2, on the real grid.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import {
  click,
  find,
  findAll,
  focus,
  render,
  scrollTo,
  triggerKeyEvent,
  waitUntil,
} from '@ember/test-helpers'
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { LatticeCellSignature } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'

const ROW_H = 32
const SCROLLER = '.lt-scroller'
const bodyRows = () => findAll('.lt-body .lt-row')
const rowIndexes = () =>
  bodyRows()
    .map(r => Number(r.getAttribute('aria-rowindex')))
    .sort((a, b) => a - b)
const cellIn = (ariaRow: number, columnId: string) =>
  find(`.lt-row[aria-rowindex="${ariaRow}"] [data-column-id="${columnId}"]`)

/** A full cell with its own @tracked state: correct only when keyed by row ID. */
class ExpandCell extends Component<LatticeCellSignature> {
  @tracked expanded = false
  toggle = () => (this.expanded = !this.expanded)
  <template>
    <button type="button" tabindex="-1" {{on "click" this.toggle}}>
      {{if this.expanded "Less" "More"}}
    </button>
  </template>
}

/** A cell that keeps its state in `cell.state`. */
class StoreCell extends Component<LatticeCellSignature> {
  get expanded() {
    return this.args.state.get('expanded') === true
  }
  toggle = () => this.args.state.set('expanded', !this.expanded)
  <template>
    <button type="button" tabindex="-1" {{on "click" this.toggle}}>
      {{if this.expanded "Less" "More"}}
    </button>
  </template>
}

module('Grid | row recycling', function (hooks) {
  setupRenderingTest(hooks)

  test('renders only the rows in view, and a far scroll reuses the row elements', async function (assert) {
    const data = demoRows(100_000)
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
    assert.dom('.lt-grid').hasAria('rowcount', '100001')
    const first = rowIndexes()
    assert.true(first.length < 25, `a small range is rendered (${first.length} rows)`)
    assert.strictEqual(first[0], 2, 'the first data row is in view')
    const elements = new Set(bodyRows().filter(r => !r.hasAttribute('data-held')))

    await scrollTo(SCROLLER, 0, 50_000 * ROW_H)
    const after = rowIndexes().filter(i => i !== 2)
    assert.true(
      after.includes(50_000 + 2),
      `the row at the scroll offset is rendered (${after.join(', ')})`,
    )
    assert.true(after.length < 25, 'the range stays small')
    const reused = bodyRows().filter(r => elements.has(r))
    assert.strictEqual(reused.length, elements.size, 'the slots reuse all their row elements')
    const row = find(`.lt-row[aria-rowindex="${50_000 + 2}"]`)!
    // `data-lt-slot`, not `data-slot`: Joinery's preflight matches `[data-slot]` (research S13).
    assert
      .dom(row)
      .hasAttribute('data-row-id', 'r50000')
      .hasAttribute('data-lt-slot')
      .doesNotHaveAttribute('data-slot')
    const rect = row.getBoundingClientRect()
    const body = find('.lt-scroller')!.getBoundingClientRect()
    assert.true(rect.top >= body.top - 1 && rect.bottom <= body.bottom + 1, 'the row is in view')
    await a11yAuditChecked()
  })

  test('a stateful full cell does not carry its state to another row', async function (assert) {
    const data = demoRows(10_000)
    const columnArgs = { 1: { cell: ExpandCell } }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    await click(`${'.lt-row[aria-rowindex="4"]'} [data-column-id="c1"] button`)
    assert
      .dom(cellIn(4, 'c1'))
      .hasText('Less', 'a click keeps the state: the row stays in its slot')
    // Another active row, so row 4 is not held.
    await focus(cellIn(10, 'c0')!)
    // A scroll by a whole pool of slots puts other rows in the same slots.
    await scrollTo(SCROLLER, 0, 3000 * ROW_H)
    const states = findAll('.lt-body .lt-row:not([data-held]) [data-column-id="c1"]').map(c =>
      c.textContent?.trim(),
    )
    assert.true(states.length > 0 && states.every(s => s === 'More'), 'no other row shows "Less"')
    await scrollTo(SCROLLER, 0, 0)
    assert
      .dom(cellIn(4, 'c1'))
      .hasText('More', 'local state goes away with the row, as ADR 0002 says')
    await a11yAuditChecked()
  })

  test('cell.state keeps the state by row ID and column ID under recycling', async function (assert) {
    const data = demoRows(10_000)
    const columnArgs = { 1: { cell: StoreCell } }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    await click(`.lt-row[aria-rowindex="4"] [data-column-id="c1"] button`)
    await scrollTo(SCROLLER, 0, 3000 * ROW_H)
    const states = findAll('.lt-body .lt-row:not([data-held]) [data-column-id="c1"]').map(c =>
      c.textContent?.trim(),
    )
    assert.true(
      states.every(s => s === 'More'),
      'no other row shows the state',
    )
    await scrollTo(SCROLLER, 0, 0)
    assert.dom(cellIn(4, 'c1')).hasText('Less', 'the state comes back with its row')
    await a11yAuditChecked()
  })

  test('the focused cell survives a far scroll and back, with DOM focus kept', async function (assert) {
    const data = demoRows(100_000)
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
    await focus(cellIn(4, 'c1')!)
    const focused = document.activeElement
    assert.dom(focused).hasAttribute('tabindex', '0').hasAria('colindex', '2')
    assert.dom(focused?.closest('.lt-row')).hasAttribute('data-held', '')

    await scrollTo(SCROLLER, 0, 5000 * ROW_H)
    assert.true(focused?.isConnected, 'the focused element stays in the DOM')
    assert.strictEqual(document.activeElement, focused, 'it keeps DOM focus')
    assert
      .dom(focused?.closest('.lt-row'))
      .hasAria('rowindex', '4')
      .hasAttribute('data-row-id', 'r2')

    await scrollTo(SCROLLER, 0, 0)
    assert.strictEqual(document.activeElement, focused, 'it keeps DOM focus after the scroll back')
    assert.strictEqual(findAll('.lt-row[aria-rowindex="4"]').length, 1, 'the held row renders once')
    assert.strictEqual(findAll('[tabindex="0"]').length, 1, 'one tab stop')
    await a11yAuditChecked()
  })

  test('a held row far below the view does not grow the scroll area of a scaled grid', async function (assert) {
    // The sizer is shorter than the rows (ADR 0003), so the virtual offset of the last row is
    // below its end: the grid must keep the held row in the body.
    const count = 1_000_000
    const data = demoRows(count)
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
    const scroller = find(SCROLLER)!
    const height = scroller.scrollHeight
    await focus(cellIn(2, 'c0')!)
    await triggerKeyEvent(document.activeElement!, 'keydown', 'End', { ctrlKey: true })
    await waitUntil(() => rowIndexes().includes(count))
    await scrollTo(SCROLLER, 0, 0)
    await waitUntil(() => rowIndexes().includes(3))
    assert.dom(`.lt-row[aria-rowindex="${count + 1}"]`).hasAttribute('data-held', '')
    assert.strictEqual(scroller.scrollHeight, height, 'the scroll height is the same')
    await a11yAuditChecked()
  })
})
