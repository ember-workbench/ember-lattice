// LatticeGrid: aligned grids, the external filter and cell notes (contract section 11).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, render, scrollTo, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { until } from '../helpers/until.ts'
import { tracked } from '@glimmer/tracking'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridColumn, GridRow } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import { demoTable } from 'test-app/grid/table-of'

const main = '[aria-label="Main"]'
const named = (label: string) => GridHarness.named(ember(), label)

class Filter {
  @tracked min = 0
  passes = (row: GridRow) => (row.original as { index: number }).index >= this.min
}

module('Grid | aligned grids', function (hooks) {
  setupRenderingTest(hooks)

  test('two grids with one @aligned handle share scroll, sizes, order and visibility', async function (assert) {
    const top = demoRows(50)
    const bottom = demoRows(1)
    const topHost = LatticeGrid.stateHost()
    const bottomHost = LatticeGrid.stateHost()
    const align = LatticeGrid.alignment()
    await render(
      <template>
        <div style="inline-size: 500px">
          <div style="block-size: 200px">
            <LatticeGrid
              @data={{top}}
              @getRowId={{demoRowId}}
              @stateHost={{topHost}}
              @label="Main"
              @aligned={{align}}
              as |g|
            >
              <DemoColumns @g={{g}} @count={{12}} />
            </LatticeGrid>
          </div>
          <div style="block-size: 100px">
            <LatticeGrid
              @data={{bottom}}
              @getRowId={{demoRowId}}
              @stateHost={{bottomHost}}
              @label="Totals"
              @aligned={{align}}
              as |g|
            >
              <DemoColumns @g={{g}} @count={{12}} />
            </LatticeGrid>
          </div>
        </div>
      </template>,
    )
    const mainGrid = named('Main')
    const totals = named('Totals')
    const topTable = demoTable(topHost)
    const bottomTable = demoTable(bottomHost)
    topTable.setColumnSizing(old => ({ ...old, c1: 180 }))
    await until(async () => (await totals.header('c1').width()) === 180, { message: 'the size' })
    assert.strictEqual(
      bottomTable.atoms.columnSizing.get()['c1'],
      180,
      'the size goes to the other table',
    )

    bottomTable.setColumnOrder([
      'c2',
      'c0',
      'c1',
      ...Array.from({ length: 9 }, (_, i) => `c${i + 3}`),
    ])
    const firstColumn = async () => (await mainGrid.columnIds())[0]
    await until(async () => (await firstColumn()) === 'c2', { message: 'the order' })
    assert.strictEqual(await firstColumn(), 'c2', 'the order goes to the other grid')

    topTable.setColumnVisibility({ c0: false })
    await until(async () => !(await totals.columnIds()).includes('c0'), { message: 'the hide' })
    // A hidden column hides in both.
    await totals.columnIds().should.not.include('c0')

    await mainGrid.scrollInline(300)
    await until(async () => (await totals.scrollLeft()) === 300, { message: 'the scroll down' })
    await totals.scrollInline(120)
    await until(async () => (await mainGrid.scrollLeft()) === 120, { message: 'the scroll up' })
    // The scroll goes both ways.
    await mainGrid.scrollLeft().should.equal(120)
    await a11yAuditChecked()
  })
  test('a grid that clamps the scroll does not pull the other grid back', async function (assert) {
    const top = demoRows(50)
    const bottom = demoRows(1)
    const align = LatticeGrid.alignment()
    await render(
      <template>
        <div style="inline-size: 500px">
          <div style="block-size: 200px">
            <LatticeGrid
              @data={{top}}
              @getRowId={{demoRowId}}
              @label="Main"
              @aligned={{align}}
              as |g|
            >
              <DemoColumns @g={{g}} @count={{13}} />
            </LatticeGrid>
          </div>
          <div style="block-size: 100px">
            <LatticeGrid
              @data={{bottom}}
              @getRowId={{demoRowId}}
              @label="Totals"
              @aligned={{align}}
              as |g|
            >
              <DemoColumns @g={{g}} @count={{12}} />
            </LatticeGrid>
          </div>
        </div>
      </template>,
    )
    const scroller = find(`${main} .lt-scroller`)!
    const end = scroller.scrollWidth - scroller.clientWidth
    await scrollTo(`${main} .lt-scroller`, end, 0)
    await new Promise(resolve => setTimeout(resolve, 300))
    await settled()
    assert.true(
      Math.abs(scroller.scrollLeft - end) < 1,
      `the main grid stays at its end (${scroller.scrollLeft} of ${end})`,
    )
    await a11yAuditChecked()
  })
})

module('Grid | external filter', function (hooks) {
  setupRenderingTest(hooks)

  test('@externalFilter hides the rows that fail; tracked state filters again', async function () {
    const data = demoRows(10)
    const filter = new Filter()
    filter.min = 6
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Filtered"
          @rowHeight={{32}}
          @externalFilter={{filter.passes}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = named('Filtered')
    await grid.rowCount().should.equal(4)
    await grid.cell(0, 'c0').text().should.equal('6')
    await grid.live().should.deep.include({ count: '4 rows' })
    filter.min = 8
    await until(async () => (await grid.rowCount()) === 2, { message: 'the new filter' })
    await grid.cell(0, 'c0').text().should.equal('8')
    await a11yAuditChecked()
  })
})

module('Grid | notes', function (hooks) {
  setupRenderingTest(hooks)

  test('@notes marks cells; hover or focus shows the note outside role=grid', async function (assert) {
    const data = demoRows(5)
    const notes = {
      noteAt: (rowId: string, columnId: string) =>
        rowId === 'r1' && columnId === 'c1' ? 'Check this value' : undefined,
    }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Notes"
          @rowHeight={{32}}
          @notes={{notes}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const grid = named('Notes')
    const noted = grid.cell(1, 'c1')
    await noted.hasNote().should.be.true()
    let count = 0
    for (const ariaRow of await grid.renderedRowIndexes()) {
      for (const column of await grid.columnIds()) {
        if (await grid.cell(ariaRow - 2, column).hasNote()) count++
      }
    }
    assert.strictEqual(count, 1, 'one cell has a note')
    await grid.popup('note').should.be.null()
    await noted.dispatch('mouseover')
    // The note is beside the grid, in the grid root, not in role=grid.
    const note = await grid.popup('note')
    assert.strictEqual(note?.text, 'Check this value')
    await noted.describedBy().should.eql([note!.id])
    const cell = await noted.self.boundingBox()
    assert.true(Math.abs(note!.bounds.y - (cell.y + cell.height)) < 2, 'under the cell')
    await noted.dispatch('mouseout')
    // It hides when the pointer leaves.
    await grid.popup('note').should.be.null()
    await noted.focus()
    // The focus shows it.
    await grid.popup('note').should.deep.include({ text: 'Check this value' })
    await a11yAuditChecked()
  })

  test('a cell with a tooltip and a note shows both, with no overlap', async function (assert) {
    const data = demoRows(5)
    const columnArgs = { 1: { tooltip: () => 'The tooltip' } }
    const notes = {
      noteAt: (rowId: string, columnId: string) =>
        rowId === 'r1' && columnId === 'c1' ? 'The note' : undefined,
    }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Both"
          @rowHeight={{32}}
          @notes={{notes}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const grid = named('Both')
    await grid.cell(1, 'c1').dispatch('mouseover')
    const tooltip = await grid.popup('tooltip')
    const note = await grid.popup('note')
    assert.strictEqual(tooltip?.text, 'The tooltip')
    assert.strictEqual(note?.text, 'The note')
    const tip = tooltip!.bounds
    const bottom = tip.y + tip.height
    assert.true(
      Math.abs(note!.bounds.y - bottom) <= 2,
      `the note is under the tooltip (tooltip ${tip.y}-${bottom}, note ${note!.bounds.y})`,
    )
    // The cell names both.
    await grid.cell(1, 'c1').describedBy().should.have.length(2)
    await a11yAuditChecked()
  })

  test('meta.lattice.cellDescription and cellInvalid: the grid merges the description with the note', async function () {
    const describe = (row: GridRow, column: GridColumn) =>
      row.id === 'r1' ? `Out of stock (${column.id})` : undefined
    const invalid = (row: GridRow) => row.id === 'r1'
    const data = demoRows(5)
    const columnArgs = { 1: { cellDescription: describe, cellInvalid: invalid } }
    const notes = {
      noteAt: (rowId: string, columnId: string) =>
        rowId === 'r1' && columnId === 'c1' ? 'The note' : undefined,
    }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Described"
          @rowHeight={{32}}
          @notes={{notes}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} @columnArgs={{columnArgs}} />
        </LatticeGrid>
      </template>,
    )
    const grid = named('Described')
    await grid.cell(1, 'c1').isInvalid().should.be.true()
    await grid.cell(0, 'c1').isInvalid().should.be.false()
    // Only the column with the hook.
    await grid.cell(1, 'c0').isInvalid().should.be.false()
    await grid.cell(1, 'c1').descriptions().should.eql(['Out of stock (c1)'])
    // The description is not in the cell text.
    await grid.cell(1, 'c1').text().should.equal('1:1')
    await grid.cell(0, 'c1').describedBy().should.eql([])
    await grid.cell(1, 'c1').dispatch('mouseover')
    // An open note keeps the description.
    await grid.cell(1, 'c1').descriptions().should.eql(['Out of stock (c1)', 'The note'])
    await a11yAuditChecked()
  })
})
