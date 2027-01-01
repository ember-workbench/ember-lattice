// The harnesses drive a static fixture that follows docs/prd/2026-12-01-m2-grid-contract/index.html section 2.
// The Grid component is not used here: these tests pin the harness, not the Grid.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, render, waitUntil } from '@ember/test-helpers'
import { on } from '@ember/modifier'
import { htmlSafe } from '@ember/template'
import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridRowModel } from '@ember-lattice/ember'
import { ServerRowModel } from '@ember-lattice/data'
import PersonColumns from 'test-app/data/person-columns'
import { peopleSource, serverFeatures } from 'test-app/data/fixtures'
import type { Person } from 'test-app/data/fixtures'

const byTeam = { grouping: ['team'] }

class ScrollState {
  @tracked scrolled = false
  onScroll = () => {
    this.scrolled = true
  }
}

const rowAt = (top: number) =>
  htmlSafe(
    `position: absolute; inset-inline-start: 0; block-size: 32px; display: flex; transform: translateY(${top}px)`,
  )
const CELL = 'inline-size: 120px'

// Contract section 2 gives .lt-scroller tabindex=-1. Inside role=grid, axe then reports
// aria-required-children (a focusable generic node), so the fixture leaves it out.
const Fixture: TOC<{ Args: { state: ScrollState } }> = <template>
  <div
    class="lt-grid"
    role="grid"
    aria-label="Orders"
    aria-rowcount="102"
    aria-colcount="3"
    aria-multiselectable="true"
    data-lt-density="normal"
    data-lt-borders="rows"
  >
    <div
      class="lt-scroller"
      style="block-size: 200px; overflow: auto; position: relative"
      {{on "scroll" @state.onScroll}}
    >
      <div class="lt-sizer" style="block-size: 3200px; position: relative">
        <div
          class="lt-header"
          {{! eslint-disable-next-line ember/template-require-context-role -- The grid is the parent of the sizer, as in LatticeGrid. }}
          role="rowgroup"
          style="position: sticky; inset-block-start: 0; z-index: 1; background: white"
        >
          <div class="lt-row lt-header-row" role="row" aria-rowindex="1" style="display: flex">
            <div
              class="lt-header-cell"
              role="columnheader"
              aria-colindex="1"
              aria-colspan="2"
              data-column-id="customer"
              style="inline-size: 240px"
            >
              <span class="lt-header-label">Customer</span>
            </div>
            <div
              class="lt-header-cell"
              role="columnheader"
              aria-colindex="3"
              data-column-id="amounts"
              style="inline-size: 120px"
            >
              <span class="lt-header-label">Amounts</span>
            </div>
          </div>
          <div class="lt-row lt-header-row" role="row" aria-rowindex="2" style="display: flex">
            <div
              class="lt-header-cell"
              role="columnheader"
              aria-colindex="1"
              data-column-id="name"
              data-pinned="start"
              style="inline-size: 120px; position: sticky; inset-inline-start: 0px"
            >
              <span class="lt-header-label">Name</span>
              {{! eslint-disable-next-line ember/template-no-nested-interactive -- The resize handle is in the header cell, as in LatticeGrid. }}
              <div
                class="lt-resize-handle"
                role="separator"
                tabindex="-1"
                aria-orientation="vertical"
                aria-valuenow="120"
                aria-valuemin="40"
                aria-valuemax="600"
                aria-label="Resize Name"
                style="display: inline-block; inline-size: 6px; block-size: 20px"
              ></div>
            </div>
            <div
              class="lt-header-cell"
              role="columnheader"
              aria-colindex="2"
              data-column-id="city"
              style="inline-size: 150px"
            >
              <span class="lt-header-label">City</span>
              {{! eslint-disable-next-line ember/template-no-nested-interactive -- The resize handle is in the header cell, as in LatticeGrid. }}
              <div
                class="lt-resize-handle"
                role="separator"
                tabindex="-1"
                aria-orientation="vertical"
                aria-valuenow="150"
                aria-valuemin="40"
                aria-valuemax="600"
                aria-label="Resize City"
                style="display: inline-block; inline-size: 6px; block-size: 20px"
              ></div>
            </div>
            <div
              class="lt-header-cell"
              role="columnheader"
              aria-colindex="3"
              aria-sort="ascending"
              data-column-id="total"
              data-pinned="end"
              style="inline-size: 120px; position: sticky; inset-inline-end: 0px"
            >
              <span class="lt-header-label">Total</span>
              {{! eslint-disable-next-line ember/template-no-nested-interactive -- The resize handle is in the header cell, as in LatticeGrid. }}
              <div
                class="lt-resize-handle"
                role="separator"
                tabindex="-1"
                aria-orientation="vertical"
                aria-valuenow="120"
                aria-valuemin="40"
                aria-valuemax="600"
                aria-label="Resize Total"
                style="display: inline-block; inline-size: 6px; block-size: 20px"
              ></div>
            </div>
          </div>
        </div>
        {{! eslint-disable-next-line ember/template-require-context-role -- The grid is the parent of the sizer, as in LatticeGrid. }}
        <div class="lt-body" role="rowgroup" style="position: relative">
          <div
            class="lt-row"
            role="row"
            aria-rowindex="3"
            data-row-id="r0"
            data-lt-slot="0"
            style={{rowAt 0}}
          >
            <div class="lt-spacer" aria-hidden="true"></div>
            <div
              class="lt-cell"
              role="gridcell"
              aria-colindex="1"
              data-column-id="name"
              data-pinned="start"
              tabindex="-1"
              style={{CELL}}
            >Ada</div>
            <div
              class="lt-cell"
              role="gridcell"
              aria-colindex="2"
              data-column-id="city"
              tabindex="0"
              style={{CELL}}
            >London</div>
            <div
              class="lt-cell"
              role="gridcell"
              aria-colindex="3"
              data-column-id="total"
              data-pinned="end"
              tabindex="-1"
              style={{CELL}}
            >10</div>
            <div class="lt-spacer" aria-hidden="true"></div>
          </div>
          <div
            class="lt-row"
            role="row"
            aria-rowindex="4"
            aria-selected="true"
            data-row-id="r1"
            data-lt-slot="1"
            style={{rowAt 32}}
          >
            <div
              class="lt-cell"
              role="gridcell"
              aria-colindex="1"
              data-column-id="name"
              data-pinned="start"
              tabindex="-1"
              style={{CELL}}
            >Grace</div>
            <div
              class="lt-cell"
              role="gridcell"
              aria-colindex="2"
              data-column-id="city"
              tabindex="-1"
              style={{CELL}}
            >Arlington</div>
            <div
              class="lt-cell"
              role="gridcell"
              aria-colindex="3"
              data-column-id="total"
              data-pinned="end"
              tabindex="-1"
              style={{CELL}}
            >20</div>
          </div>
          <div
            class="lt-row"
            role="row"
            aria-rowindex="5"
            data-row-id="r2"
            data-lt-slot="2"
            style={{rowAt 64}}
          >
            <div
              class="lt-cell"
              role="gridcell"
              aria-colindex="1"
              data-column-id="name"
              data-pinned="start"
              tabindex="-1"
              style={{CELL}}
            >Linus</div>
            <div
              class="lt-cell"
              role="gridcell"
              aria-colindex="2"
              data-column-id="city"
              tabindex="-1"
              style={{CELL}}
            >Helsinki</div>
            <div
              class="lt-cell"
              role="gridcell"
              aria-colindex="3"
              data-column-id="total"
              data-pinned="end"
              tabindex="-1"
              style={{CELL}}
            >30</div>
          </div>
          {{#if @state.scrolled}}
            <div
              class="lt-row"
              role="row"
              aria-rowindex="52"
              data-row-id="r49"
              data-lt-slot="3"
              style={{rowAt 1568}}
            >
              <div
                class="lt-cell"
                role="gridcell"
                aria-colindex="1"
                data-column-id="name"
                data-pinned="start"
                tabindex="-1"
                style={{CELL}}
              >Late</div>
              <div
                class="lt-cell"
                role="gridcell"
                aria-colindex="2"
                data-column-id="city"
                tabindex="-1"
                style={{CELL}}
              >Oslo</div>
              <div
                class="lt-cell"
                role="gridcell"
                aria-colindex="3"
                data-column-id="total"
                data-pinned="end"
                tabindex="-1"
                style={{CELL}}
              >40</div>
            </div>
          {{/if}}
        </div>
      </div>
    </div>
  </div>
</template>

/** Records the events of the given types that reach the document. */
function recordEvents(...types: string[]) {
  const seen: Event[] = []
  const listener = (event: Event) => seen.push(event)
  for (const type of types) document.addEventListener(type, listener, true)
  return {
    seen,
    stop: () => types.forEach(type => document.removeEventListener(type, listener, true)),
  }
}

module('test-support | GridHarness', function (hooks) {
  setupRenderingTest(hooks)

  let state: ScrollState
  hooks.beforeEach(async function () {
    const current = new ScrollState()
    state = current
    await render(<template><Fixture @state={{current}} /></template>)
  })

  test('it finds the grid by its accessible name', async function (assert) {
    await assert.harness(GridHarness.named(ember(), 'Orders')).isPresent()
    await assert.harness(GridHarness.named(ember(), 'Invoices')).isAbsent()
    await a11yAudit()
  })

  test('focusedCell reads the cell with the focus; a cell reads its pinned side', async function () {
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.focusedCell.should.be.null()
    await grid.cell(1, 'city').focus()
    await grid.focusedCell.should.eql({ rowIndex: 1, column: 'city' })
    await grid.cell(0, 'name').isPinned.should.equal('start')
    await grid.cell(0, 'city').isPinned.should.be.null()
    await a11yAudit()
  })

  test('rowCount, columnCount and renderedRowIndexes read the ARIA counts', async function () {
    const grid = GridHarness.named(ember(), 'Orders')
    // Aria-rowcount minus the 2 header rows.
    await grid.rowCount().should.equal(100)
    await grid.columnCount().should.equal(3)
    await grid.renderedRowIndexes().should.eql([3, 4, 5])
    await a11yAudit()
  })

  test('renderedRowIds and columnTexts read the rendered rows in aria-rowindex order', async function () {
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.renderedRowIds().should.eql(['r0', 'r1', 'r2'])
    await grid.columnTexts('name').should.eql(['Ada', 'Grace', 'Linus'])
    await grid.columnTexts('City').should.eql(['London', 'Arlington', 'Helsinki'])
    await a11yAudit()
  })

  test('headers() lists every column header in DOM order', async function (assert) {
    const grid = GridHarness.named(ember(), 'Orders')
    assert.strictEqual(await grid.headers().count(), 5)
    assert.deepEqual(await grid.headers().map(header => header.text()), [
      'Customer',
      'Amounts',
      'Name',
      'City',
      'Total',
    ])
    await a11yAudit()
  })

  test('header(name) reads the sort, the width and the pin side', async function (assert) {
    const grid = GridHarness.named(ember(), 'Orders')
    const name = grid.header('Name')
    await name.text().should.equal('Name')
    await name.sort().should.equal('none')
    await name.width().should.equal(120)
    await name.isPinned().should.equal('start')
    await grid.header('City').isPinned().should.be.null()
    await grid.header('City').width().should.equal(150)
    await grid.header('Total').sort().should.equal('ascending')
    await grid.header('Total').isPinned().should.equal('end')
    await assert.harness(grid.header('Nope')).isAbsent()
    await a11yAudit()
  })

  test('toggleSort clicks the header', async function (assert) {
    const events = recordEvents('click')
    await GridHarness.named(ember(), 'Orders').header('City').toggleSort()
    events.stop()
    assert.strictEqual(events.seen.length, 1)
    assert.strictEqual(
      (events.seen[0]!.target as Element)
        .closest('[role="columnheader"]')
        ?.getAttribute('data-column-id'),
      'city',
    )
    await a11yAudit()
  })

  test('resizeBy drags the separator by dx with pointer events', async function (assert) {
    const events = recordEvents('pointerdown', 'pointermove', 'pointerup')
    await GridHarness.named(ember(), 'Orders').header('City').resizeBy(40)
    events.stop()
    const seen = events.seen as PointerEvent[]
    assert.deepEqual(
      seen.map(event => event.type),
      ['pointerdown', 'pointermove', 'pointerup'],
    )
    assert.true(
      seen.every(event => (event.target as Element).getAttribute('aria-label') === 'Resize City'),
    )
    assert.strictEqual(seen[1]!.clientX - seen[0]!.clientX, 40)
    assert.strictEqual(seen[2]!.clientX - seen[0]!.clientX, 40)
    await a11yAudit()
  })

  test('resizeTo drags the separator by the CSS px to a width, in steps', async function (assert) {
    const events = recordEvents('pointerdown', 'pointermove', 'pointerup')
    const city = GridHarness.named(ember(), 'Orders').header('City')
    await city.width().should.equal(150)
    const header = document.querySelector<HTMLElement>(
      '[role="columnheader"][data-column-id="city"]',
    )!
    // The test container is scaled: a CSS px is this many pointer px.
    const scale = header.getBoundingClientRect().width / header.offsetWidth
    await city.resizeTo(190, 3)
    events.stop()
    const seen = events.seen as PointerEvent[]
    assert.deepEqual(
      seen.map(event => event.type),
      ['pointerdown', 'pointermove', 'pointermove', 'pointermove', 'pointerup'],
    )
    const moved = seen.map(event => event.clientX - seen[0]!.clientX)
    assert.deepEqual(
      moved.map(px => Math.round(px / scale)),
      [0, 13, 27, 40, 40],
      'three steps to 40 CSS px more',
    )
    await a11yAudit()
  })

  test('a header from headers() can resize too', async function (assert) {
    const events = recordEvents('pointerdown')
    await GridHarness.named(ember(), 'Orders').headers().nth(2).resizeBy(-10)
    events.stop()
    assert.strictEqual(
      (events.seen[0]!.target as Element).getAttribute('aria-label'),
      'Resize Name',
    )
    await a11yAudit()
  })

  test('cell(rowIndex, column) finds a cell by column id or by header text', async function (assert) {
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.cell(0, 'name').text().should.equal('Ada')
    await grid.cell(1, 'City').text().should.equal('Arlington')
    await grid.cell(2, 'total').text().should.equal('30')
    await assert.harness(grid.cell(1, 'Name')).readsAs('Grace')
    await assert.harness(grid.cell(60, 'name')).isAbsent()
    await a11yAudit()
  })

  test('a cell reports if it is active or selected', async function () {
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.cell(0, 'city').isActive().should.be.true()
    await grid.cell(0, 'name').isActive().should.be.false()
    await grid.cell(1, 'name').isSelected().should.be.true()
    await grid.cell(0, 'name').isSelected().should.be.false()
    await a11yAudit()
  })

  test('activeCell gives the position of the tab stop', async function () {
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.activeCell().should.eql({ rowIndex: 0, column: 'city' })
    find('[tabindex="0"]')!.setAttribute('tabindex', '-1')
    await grid.activeCell().should.be.null()
    await a11yAudit()
  })

  test('cell focus, click and doubleClick reach the cell', async function (assert) {
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.cell(2, 'city').focus()
    assert.strictEqual(document.activeElement?.textContent, 'Helsinki')

    const events = recordEvents('click', 'dblclick')
    await grid.cell(1, 'total').click()
    assert.deepEqual(
      events.seen.map(event => [event.type, (event.target as Element).textContent]),
      [['click', '20']],
    )
    events.seen.length = 0
    await grid.cell(0, 'total').doubleClick()
    events.stop()
    assert.deepEqual(
      events.seen.map(event => [event.type, (event.target as Element).textContent]),
      [
        ['click', '10'],
        ['click', '10'],
        ['dblclick', '10'],
      ],
    )
    await a11yAudit()
  })

  test('press sends a key to the active cell, with or without modifiers', async function (assert) {
    const grid = GridHarness.named(ember(), 'Orders')
    const events = recordEvents('keydown')
    await grid.press('ArrowDown')
    await grid.press('Home', { ctrlKey: true })
    await grid.press(' ', { shiftKey: true })
    events.stop()
    const seen = events.seen as KeyboardEvent[]
    assert.deepEqual(
      seen.map(event => [
        event.key,
        event.ctrlKey,
        event.shiftKey,
        (event.target as Element).textContent,
      ]),
      [
        ['ArrowDown', false, false, 'London'],
        ['Home', true, false, 'London'],
        [' ', false, true, 'London'],
      ],
    )
    await a11yAudit()
  })

  test('scrollToRow sets scrollTop from the row height', async function (assert) {
    await GridHarness.named(ember(), 'Orders').scrollToRow(2)
    assert.strictEqual(find('.lt-scroller')!.scrollTop, 64)
    await a11yAudit()
  })

  test('scrollToRow waits until the row renders', async function (assert) {
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.scrollToRow(49)
    assert.strictEqual(find('.lt-scroller')!.scrollTop, 49 * 32)
    await grid.renderedRowIndexes().should.eql([3, 4, 5, 52])
    await grid.cell(49, 'name').text().should.equal('Late')
    await a11yAudit()
  })

  test('scrollToRow maps the offset when the sizer is scaled (ADR 0003)', async function (assert) {
    // A sizer of half the rows height. As in the Grid (ADR 0003), both ranges include the sticky
    // header: ratio = (rows + header - viewport) / (scrollHeight - viewport).
    ;(find('.lt-sizer') as HTMLElement).style.blockSize = '1600px'
    const scroller = find('.lt-scroller') as HTMLElement
    const header = (find('.lt-header') as HTMLElement).offsetHeight
    const virtualRange = 3200 + header - scroller.clientHeight
    const realRange = scroller.scrollHeight - scroller.clientHeight
    assert.true(realRange < virtualRange, 'the fixture is scaled')
    await GridHarness.named(ember(), 'Orders').scrollToRow(49)
    const expected = (49 * 32 * realRange) / virtualRange
    assert.true(Math.abs(find('.lt-scroller')!.scrollTop - expected) <= 1)
    await a11yAudit()
  })

  test('scrollToRow rejects when the row does not render in time', async function (assert) {
    state.scrolled = true // the late row is already there; row 80 never comes
    await assert.rejects(
      GridHarness.named(ember(), 'Orders').scrollToRow(80, { timeout: 50 }),
      /row 80/,
    )
    await a11yAudit()
  })

  test('headerRowCount, columnIds and renderedCellCount read the header and body rows', async function () {
    const grid = GridHarness.named(ember(), 'Orders')
    // The group row and the leaf row.
    await grid.headerRowCount().should.equal(2)
    // The leaf row only.
    await grid.columnIds().should.eql(['name', 'city', 'total'])
    // 3 rendered rows of 3 cells.
    await grid.renderedCellCount().should.equal(9)
    await a11yAudit()
  })

  test('tabStopCount counts the cells and headers with tabindex=0; a header can be active', async function () {
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.tabStopCount().should.equal(1)
    await grid.header('Name').isActive().should.be.false()
    find('[role="gridcell"][tabindex="0"]')!.setAttribute('tabindex', '-1')
    find('[role="columnheader"][data-column-id="name"]')!.setAttribute('tabindex', '0')
    await grid.tabStopCount().should.equal(1)
    await grid.header('Name').isActive().should.be.true()
    // ActiveCell sees body cells only.
    await grid.activeCell().should.be.null()
    await a11yAudit()
  })

  test('a header reads its separator value and resizes with a key', async function (assert) {
    const name = GridHarness.named(ember(), 'Orders').header('Name')
    await name.resizeValue().should.equal(120)
    const events = recordEvents('keydown')
    await name.resizeWithKey('ArrowRight')
    events.stop()
    const seen = events.seen as KeyboardEvent[]
    assert.deepEqual(
      seen.map(event => [event.key, (event.target as Element).getAttribute('aria-label')]),
      [['ArrowRight', 'Resize Name']],
    )
    assert.strictEqual(document.activeElement?.getAttribute('aria-label'), 'Resize Name')
    await a11yAudit()
  })

  test('a header presses a key on itself', async function (assert) {
    // A grid header has a tabindex; the static fixture gives one to City.
    find('[role="columnheader"][data-column-id="city"]')!.setAttribute('tabindex', '-1')
    const events = recordEvents('keydown')
    await GridHarness.named(ember(), 'Orders').header('City').press('Enter')
    events.stop()
    const seen = events.seen as KeyboardEvent[]
    assert.deepEqual(
      seen.map(event => event.key),
      ['Enter'],
    )
    assert.strictEqual(
      (seen[0]!.target as Element).closest('[role="columnheader"]')?.getAttribute('data-column-id'),
      'city',
    )
    await a11yAudit()
  })

  test('toggleSort with modifiers sends a click with the modifier keys', async function (assert) {
    const events = recordEvents('click')
    await GridHarness.named(ember(), 'Orders').header('City').toggleSort({ shiftKey: true })
    events.stop()
    const seen = events.seen as MouseEvent[]
    assert.strictEqual(seen.length, 1)
    assert.true(seen[0]!.shiftKey)
    assert.strictEqual(
      (seen[0]!.target as Element).closest('[role="columnheader"]')?.getAttribute('data-column-id'),
      'city',
    )
    await a11yAudit()
  })

  test('a cell presses a key on itself, with or without modifiers', async function (assert) {
    const grid = GridHarness.named(ember(), 'Orders')
    const events = recordEvents('keydown')
    await grid.cell(1, 'city').press(' ')
    await grid.cell(2, 'name').press('a', { ctrlKey: true })
    events.stop()
    const seen = events.seen as KeyboardEvent[]
    assert.deepEqual(
      seen.map(event => [event.key, event.ctrlKey, (event.target as Element).textContent]),
      [
        [' ', false, 'Arlington'],
        ['a', true, 'Linus'],
      ],
    )
    await a11yAudit()
  })

  test('rowHeight and rowOffset read the height and the translateY of a rendered row', async function (assert) {
    const grid = GridHarness.named(ember(), 'Orders')
    await grid.rowHeight(1).should.equal(32)
    await grid.rowOffset(0).should.equal(0)
    await grid.rowOffset(1).should.equal(32)
    await grid.rowOffset(2).should.equal(64)
    await assert.rejects(grid.rowHeight(60), /row 60/)
    await assert.rejects(grid.rowOffset(60), /row 60/)
    await a11yAudit()
  })

  test('a cell waits until its row renders', async function (assert) {
    const grid = GridHarness.named(ember(), 'Orders')
    setTimeout(() => (state.scrolled = true), 50)
    await grid.cell(49, 'name').self.waitFor('visible', { timeout: 2000 })
    await grid.cell(49, 'name').text().should.equal('Late')
    await assert.rejects(grid.cell(80, 'name').self.waitFor('visible', { timeout: 50 }))
    await a11yAudit()
  })
})

module('test-support | GridHarness on a treegrid', function (hooks) {
  setupRenderingTest(hooks)

  test('it finds a server-grouped grid (role=treegrid) and reads its rows', async function (assert) {
    const source = peopleSource(30)
    source.auto = true
    const rows = ServerRowModel.forGrid({ source, blockSize: 20 })
    await render(
      <template>
        <LatticeGrid
          @rowModel={{rows}}
          @features={{serverFeatures}}
          @initialState={{byTeam}}
          @label="People"
          @rowHeight={{32}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await waitUntil(() => find('.lt-group-label'))
    const grid = GridHarness.named(ember(), 'People', [], 'treegrid')
    await assert.harness(grid).isPresent()
    // Three group rows.
    await grid.rowCount().should.equal(3)
    await grid.columnCount().should.equal(3)
    await grid.renderedRowIndexes().should.eql([2, 3, 4])
    // The group cell.
    await grid.cell(0, 'Team').text().should.equal('blue (10)')
    await grid.cell(0, 'name').click()
    await grid.activeCell().should.eql({ rowIndex: 0, column: 'name' })
    await grid.scrollToRow(2)
    await assert.harness(GridHarness.named(ember(), 'People')).isAbsent()
    await a11yAudit()
  })

  test('rowCount does not count the grand total row', async function () {
    const source = peopleSource(30)
    source.auto = true
    const rows = ServerRowModel.forGrid({
      source,
      blockSize: 20,
      aggregate: [{ column: 'salary', fn: 'sum' }],
    })
    await render(
      <template>
        <LatticeGrid
          @rowModel={{rows}}
          @features={{serverFeatures}}
          @initialState={{byTeam}}
          @label="People"
          @rowHeight={{32}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await waitUntil(() => find('.lt-total-row') && find('.lt-group-label'))
    const grid = GridHarness.named(ember(), 'People', [], 'treegrid')
    // Three group rows, not the total row.
    await grid.rowCount().should.equal(3)
    await a11yAudit()
  })

  test('findMatch reads data-find-match; rowCount does not count the floating filter row', async function () {
    const FloatingInput: TOC<{ Args: { column: { id: string } } }> = <template>
      <input type="text" tabindex="-1" aria-label="Filter {{@column.id}}" />
    </template>
    const rows: GridRowModel<Person> = {
      rowCount: 3,
      displayCount: 3,
      setRange: () => {},
      rowAt: () => undefined,
    }
    const rowModel = () => rows
    const findModel = { matchAt: () => undefined }
    await render(
      <template>
        <LatticeGrid
          @rowModel={{rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{32}}
          @floatingFilter={{FloatingInput}}
          @find={{findModel}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'People')
    // Not the floating filter row.
    await grid.rowCount().should.equal(3)
    await render(
      <template>
        <div role="grid" aria-label="Found" aria-rowcount="2">
          <div role="rowgroup"><div role="row" aria-rowindex="1">
              <div role="columnheader" aria-colindex="1" data-column-id="a">A</div>
            </div></div>
          <div role="rowgroup"><div role="row" aria-rowindex="2">
              <div
                role="gridcell"
                aria-colindex="1"
                data-column-id="a"
                data-find-match="current"
              >x</div>
            </div></div>
        </div>
      </template>,
    )
    const found = GridHarness.named(ember(), 'Found')
    await found.cell(0, 'a').findMatch().should.equal('current')
    await a11yAudit()
  })

  test('a group cell reads the level and the expanded state of its row, and toggles the group', async function (assert) {
    const source = peopleSource(30)
    source.auto = true
    const rows = ServerRowModel.forGrid({ source, blockSize: 20 })
    await render(
      <template>
        <LatticeGrid
          @rowModel={{rows}}
          @features={{serverFeatures}}
          @initialState={{byTeam}}
          @label="People"
          @rowHeight={{32}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'People', [], 'treegrid')
    const blue = grid.cell(0, 'Team')
    await blue.self.waitFor('visible', { timeout: 5000 })
    assert.strictEqual(await blue.level(), 1)
    assert.false(await blue.isExpanded())
    await blue.toggleGroup()
    assert.true(await blue.isExpanded())
    await grid.cell(1, 'Team').self.waitFor('visible', { timeout: 5000 })
    // A row of the group.
    await grid.cell(1, 'Team').level().should.equal(2)
    await a11yAudit()
  })

  test('toggleRowSelection clicks the checkbox in the row', async function (assert) {
    await render(
      <template>
        <div role="grid" aria-label="Picks" aria-rowcount="2">
          <div role="rowgroup"><div role="row" aria-rowindex="1">
              <div role="columnheader" aria-colindex="1" data-column-id="a">A</div>
            </div></div>
          <div role="rowgroup"><div role="row" aria-rowindex="2">
              {{! eslint-disable-next-line ember/template-no-nested-interactive -- A control in a cell is the ARIA grid pattern. }}
              <div role="gridcell" aria-colindex="1" data-column-id="a"><input
                  type="checkbox"
                  aria-label="Select row"
                /></div>
            </div></div>
        </div>
      </template>,
    )
    await GridHarness.named(ember(), 'Picks').rowCheckbox(0).should.eql({
      name: 'Select row',
      checked: null,
      tabIndex: null,
    })
    await GridHarness.named(ember(), 'Picks').toggleRowSelection(0)
    assert.true((find('input') as HTMLInputElement).checked)
    await assert.rejects(GridHarness.named(ember(), 'Picks').toggleRowSelection(5), /row 5/)
    await a11yAudit()
  })
})
