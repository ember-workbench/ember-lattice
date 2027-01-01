// LatticeGrid extension points (contract section 9): density, find, scroll to a cell, the side
// bar, the header slot, the floating filter row, the live region and the context menu hook.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { install } from '@harnessed-ts/qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, rerender, settled } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridColumn, GridContextTarget, GridHeaderApi } from '@ember-lattice/ember'
import { on } from '@ember/modifier'
import { fn, array } from '@ember/helper'
import { createQuery, role, testId } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { FloatingFilterHarness, GridHarness } from '@ember-lattice/test-support'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import {
  cellSelectionFeature,
  constructTable,
  emberReactivityBindings,
  rowSelectionFeature,
  tableFeatures,
} from '@ember-lattice/core'

/** A table with both the row selection and the cell selection features. */
function bothSelections() {
  const features = tableFeatures({
    coreReactivityFeature: emberReactivityBindings(),
    rowSelectionFeature,
    cellSelectionFeature,
  })
  return constructTable({
    features,
    columns: [
      { id: 'a', header: 'A', accessorFn: (row: { i: number }) => `a${row.i}` },
      { id: 'b', header: 'B', accessorFn: (row: { i: number }) => `b${row.i}` },
    ],
    data: Array.from({ length: 4 }, (_, i) => ({ i })),
    getRowId: (row: { i: number }) => `r${row.i}`,
  })
}

install(QUnit)

class Density {
  @tracked value: 'compact' | 'normal' | 'comfortable' = 'comfortable'
}

module('Grid | extension points', function (hooks) {
  setupRenderingTest(hooks)

  test('@density sets data-lt-density; the default is normal', async function () {
    const data = demoRows(5)
    const density = new Density()
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="A"
          @density={{density.value}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="B" as |g|>
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    await GridHarness.named(ember(), 'A').density().should.equal('comfortable')
    await GridHarness.named(ember(), 'B').density().should.equal('normal')
    density.value = 'compact'
    await rerender()
    await GridHarness.named(ember(), 'A').density().should.equal('compact')
    await a11yAuditChecked()
  })

  test('@find puts data-find-match on the cells; scrollToCell moves the active cell to a row', async function (assert) {
    const data = demoRows(1000)
    const handle = LatticeGrid.stateHost()
    const findModel = {
      matchAt: (rowId: string, columnId: string) =>
        rowId === 'r1' && columnId === 'c1'
          ? ('current' as const)
          : rowId === 'r2' && columnId === 'c1'
            ? ('match' as const)
            : undefined,
    }
    await render(
      <template>
        <div style="block-size: 300px; display: grid">
          <LatticeGrid
            @data={{data}}
            @getRowId={{demoRowId}}
            @label="Find"
            @rowHeight={{32}}
            @find={{findModel}}
            @stateHost={{handle}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{3}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Find')
    await grid.cell(1, 'c1').findMatch().should.equal('current')
    await grid.cell(2, 'c1').findMatch().should.equal('match')
    await grid.cell(0, 'c1').findMatch().should.be.null()
    assert.true(handle.scrollToCell('r900', 'c2'), 'the row is found')
    await settled()
    // The active cell is rendered and has tabindex=0.
    await grid.activeCell().should.eql({ rowIndex: 900, column: 'c2' })
    assert.false(handle.scrollToCell('nope', 'c2'), 'an unknown row')
    await a11yAuditChecked()
  })

  test('the sideBar block renders at the inline end of .lt-grid-root, outside role=grid', async function () {
    const rows = demoRows(5)
    await render(
      <template>
        <LatticeGrid @data={{rows}} @getRowId={{demoRowId}} @label="Side">
          <:columns as |g|><DemoColumns @g={{g}} @count={{2}} /></:columns>
          <:sideBar><nav aria-label="Tools" class="tools">Tools</nav></:sideBar>
        </LatticeGrid>
      </template>,
    )
    // The side bar region is in the root, after the grid (so outside role=grid).
    await GridHarness.named(ember(), 'Side').regions().should.eql(['grid', 'side-bar'])
    await createQuery(ember(), [], role('navigation', { name: 'Tools' })).should.readAs('Tools')
    await a11yAuditChecked()
  })

  test('meta.lattice.header renders in the header cell; a click in it does not sort', async function () {
    const Slot: TOC<{ Args: { column: GridColumn } }> = <template>
      <button type="button" class="slot" tabindex="-1">{{@column.id}} menu</button>
    </template>
    const data = demoRows(5)
    const columnArgs = { 0: { headerEnd: Slot } }
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Slot" as |g|>
          <DemoColumns @g={{g}} @count={{2}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Slot')
    await grid.header('Column 0').slotText().should.equal('c0 menu')
    await grid.header('Column 1').slotText().should.be.null()
    await createQuery(ember(), [], role('button', { name: 'c0 menu' })).click()
    await grid.header('Column 0').sort().should.equal('none')
    // F2 on the header cell moves the focus into the slot; Escape goes back.
    await grid.header('Column 0').press('F2')
    await grid.focusedPart().should.equal('c0 menu')
    await createQuery(ember(), [], role('button', { name: 'c0 menu' })).press('Escape')
    await grid.header('Column 0').isFocused().should.be.true()
    await grid.tabStopCount().should.equal(1)
    await a11yAuditChecked()
  })

  test('a header with a slot has the label as its name; the slot gets the grid API', async function (assert) {
    const Slot: TOC<{ Args: { column: GridColumn; grid: GridHeaderApi } }> = <template>
      <button
        type="button"
        class="slot"
        tabindex="-1"
        {{on "click" (fn @grid.autoSizeColumns (array @column.id))}}
      >{{@column.id}} menu</button>
    </template>
    const data = demoRows(5)
    const columnArgs = { 0: { headerEnd: Slot } }
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Slot" as |g|>
          <DemoColumns @g={{g}} @count={{2}} @width={{400}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Slot')
    // The slot button has its own name; the header name is the label only.
    await assert.harness(grid.header('Column 0')).isPresent()
    assert.strictEqual(
      await createQuery(ember(), [], role('columnheader', { name: 'Column 0' })).count(),
      1,
      'the accessible name of the header is its label',
    )
    await createQuery(ember(), [], role('button', { name: 'c0 menu' })).click()
    assert.true(
      (await grid.header('Column 0').width()) < 400,
      'the slot sizes its column through the grid API',
    )
    // The other column keeps its size.
    await grid.header('Column 1').width().should.equal(400)
    await a11yAuditChecked()
  })

  test('@floatingFilter adds a header row; aria-rowcount and the body row indexes count it', async function () {
    const Floating: TOC<{ Args: { column: GridColumn } }> = <template>
      <input type="text" tabindex="-1" aria-label="Filter {{@column.id}}" class="ff" />
    </template>
    const data = demoRows(5)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Floating"
          @floatingFilter={{Floating}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Floating')
    // aria-rowcount is 7: 5 rows and 2 header rows (the floating row is the second).
    await grid.rowCount().should.equal(5)
    await grid.headerRowCount().should.equal(2)
    await FloatingFilterHarness.named(ember(), 'c0', grid).should.not.be.absent()
    await FloatingFilterHarness.named(ember(), 'c1', grid).should.not.be.absent()
    await grid.renderedRowIds().should.eql(['r0', 'r1', 'r2', 'r3', 'r4'])
    await grid.renderedRowIndexes().should.eql([3, 4, 5, 6, 7])
    // The arrow keys go from the header row to the floating row, then to the body.
    await grid.header('Column 0').press('ArrowDown')
    await grid.focusedPart().should.equal('filter c0')
    await grid.pressFocused('Enter')
    await grid.focusedPart().should.equal('Filter c0')
    await grid.pressFocused('Escape')
    await grid.focusedPart().should.equal('filter c0')
    await grid.pressFocused('ArrowDown')
    await grid.focusedPart().should.equal('cell 0 c0')
    await grid.tabStopCount().should.equal(1)
    await a11yAuditChecked()
  })

  test('the live region announces a sort change and the row count', async function () {
    const data = demoRows(5)
    await render(
      <template>
        <LatticeGrid @data={{data}} @getRowId={{demoRowId}} @label="Live" as |g|>
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Live')
    // The live region is a child of the grid root, outside role=grid.
    await grid.live().should.deep.include({ role: 'status', count: '5 rows' })
    await grid.header('Column 1').toggleSort()
    await grid.live().should.deep.include({ message: 'Sorted by Column 1, ascending' })
    await grid.header('Column 1').toggleSort()
    await grid.live().should.deep.include({ message: 'Sorted by Column 1, descending' })
    await a11yAuditChecked()
  })

  test('a right click, Shift+F10 and the ContextMenu key call @onCellContextMenu once with the cell', async function (assert) {
    const data = demoRows(5)
    const calls: string[] = []
    const onMenu = (target: GridContextTarget) =>
      calls.push(`${target.row.id}/${target.column.id}/${target.keyboard ? 'key' : 'pointer'}`)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Menu"
          @onCellContextMenu={{onMenu}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Menu')
    await grid.cell(1, 'c1').dispatch('contextmenu', { clientX: 5, clientY: 5 })
    await grid.activeCell().should.eql({ rowIndex: 1, column: 'c1' })
    await grid.cell(0, 'c0').focus()
    await grid.cell(0, 'c0').press('F10', { shiftKey: true })
    // The browser fires contextmenu after Shift+F10: it must not call the hook again.
    await grid.cell(0, 'c0').dispatch('contextmenu', { clientX: 0, clientY: 0 })
    await grid.cell(0, 'c0').press('ContextMenu')
    assert.deepEqual(calls, ['r1/c1/pointer', 'r0/c0/key', 'r0/c0/key'])
    await a11yAuditChecked()
  })

  test('the contextMenu block renders in the overlay with the target', async function () {
    const rows = demoRows(5)
    await render(
      <template>
        <LatticeGrid @data={{rows}} @getRowId={{demoRowId}} @label="Menu">
          <:columns as |g|><DemoColumns @g={{g}} @count={{2}} /></:columns>
          <:contextMenu as |menu|>
            {{#if menu.target}}
              <p data-testid="menu-target">{{menu.target.row.id}} {{menu.target.column.id}}</p>
            {{/if}}
          </:contextMenu>
        </LatticeGrid>
      </template>,
    )
    const target = createQuery(ember(), [], testId('menu-target'))
    await target.should.be.absent()
    await GridHarness.named(ember(), 'Menu')
      .cell(2, 'c0')
      .dispatch('contextmenu', { clientX: 5, clientY: 5 })
    await target.should.readAs('r2 c0')
    await a11yAuditChecked()
  })

  test('Ctrl+A: with the cell selection on, it selects all cells and no rows (section 8)', async function (assert) {
    const table = bothSelections()
    await render(<template><LatticeGrid @table={{table}} @label="Both" /></template>)
    const grid = GridHarness.named(ember(), 'Both')
    await grid.cell(0, 'a').focus()
    await grid.cell(0, 'a').press('A', { ctrlKey: true })
    await grid.selectedCellCount().should.equal(8)
    assert.deepEqual(table.atoms.rowSelection.get(), {}, 'no row is selected')
    await grid.selectedRowIds().should.eql([])
    await a11yAuditChecked()
  })
})
