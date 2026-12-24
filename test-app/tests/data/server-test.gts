// The server row model on LatticeGrid: lazy group levels, a block cache for each group, the
// grand total row and transactions by route (plan 5.2).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, render, scrollTo, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { until } from '../helpers/until.ts'
import { tracked } from '@glimmer/tracking'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { ServerRowModel } from '@ember-lattice/data'
import { rowExpandingFeature, tableFeatures } from '@ember-lattice/core'
import { applyGridState, gridState } from '@ember-lattice/state'
import PersonColumns from 'test-app/data/person-columns'
import { KeptModel, peopleSource, serverFeatures } from 'test-app/data/fixtures'
import type { Person } from 'test-app/data/fixtures'
import { renderedTable, serverTable } from 'test-app/grid/table-of'

const ROW_H = 32
/** The People grid: a treegrid with groups, else a grid. */
const people = (kind: 'grid' | 'treegrid' = 'treegrid') =>
  GridHarness.named(ember(), 'People', [], kind)
/** The text of a cell, or undefined when its row is not rendered yet. */
const textAt = (grid: GridHarness, rowIndex: number, column: string) =>
  grid
    .cell(rowIndex, column)
    .text()
    .catch(() => undefined)
/** Waits until the first group row is there. The group label is in the first column: Team. */
const groupRows = (grid: GridHarness) =>
  until(
    () =>
      grid
        .cell(0, 'team')
        .isExpandable()
        .catch(() => false),
    { message: 'a group row' },
  )

/** The server features and the expanding feature: the expanded groups are table state. */
const expandingFeatures = tableFeatures({ ...serverFeatures, rowExpandingFeature })
const byTeam = { grouping: ['team'] }

module('Data | server row model', function (hooks) {
  setupRenderingTest(hooks)

  test('group rows expand lazily, each with its own block cache', async function (assert) {
    const source = peopleSource(30)
    source.auto = true
    const kept = new KeptModel(
      ServerRowModel.forGrid({
        source,
        blockSize: 20,
        aggregate: [{ column: 'salary', fn: 'sum' }],
      }),
    )
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @initialState={{byTeam}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const model = kept.model
    const grid = people()
    await groupRows(grid)
    // Three groups; the header row and the total row are not data rows.
    await grid.rowCount().should.equal(3)
    await grid.totalRow().should.not.be.null()
    await grid.cell(0, 'team').level().should.equal(1)
    await grid.cell(0, 'team').isExpanded().should.be.false()
    await grid.cell(0, 'team').groupLabel().should.equal('blue (10)')
    assert.deepEqual(source.requests[0]?.group, { by: ['team'], keys: [] })
    const blueSum = Array.from({ length: 10 }, (_, k) => 1000 + 3 * k + 2).reduce((a, b) => a + b)
    // The aggregate shows in its column.
    await grid.cell(0, 'salary').text().should.equal(String(blueSum))
    assert.strictEqual(model.grandTotal?.['salary'], 30 * 1000 + (29 * 30) / 2, 'the grand total')

    await grid.cell(0, 'team').toggleGroup()
    await until(async () => (await textAt(grid, 1, 'name')) === 'Person 2')
    assert.deepEqual(source.requests.at(-1)?.group, { by: ['team'], keys: ['blue'] })
    await grid.cell(0, 'team').isExpanded().should.be.true()
    await grid.cell(1, 'team').level().should.equal(2)
    await grid.cell(1, 'team').isExpandable().should.be.false()
    await grid.rowCount().should.equal(13)
    await grid.cell(11, 'team').groupLabel().should.equal('green (10)')
    await a11yAuditChecked()

    model.applyTransaction({
      v: 1,
      route: ['blue'],
      update: [{ id: 2, name: 'Ada', team: 'blue', salary: 1 }],
    })
    await settled()
    // A transaction by route updates the row in place.
    await grid.cell(1, 'name').text().should.equal('Ada')

    await grid.cell(0, 'team').toggleGroup()
    await grid.rowCount().should.equal(3)
    await grid.cell(1, 'team').level().should.equal(1)
    await a11yAuditChecked()
  })

  test('without grouping, it is a flat grid of leaf rows', async function () {
    const source = peopleSource(30)
    source.auto = true
    const rows = ServerRowModel.forGrid({ source, blockSize: 20 })
    await render(
      <template>
        <LatticeGrid
          @rowModel={{rows}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = people('grid')
    await until(async () => (await textAt(grid, 0, 'name')) === 'Person 0')
    await grid.rowCount().should.equal(30)
    // No rendered row has a group toggle.
    for (const ariaRow of await grid.renderedRowIndexes()) {
      await grid
        .cell(ariaRow - 2, 'name')
        .toggleLabel()
        .should.be.null()
    }
    await a11yAuditChecked()
  })

  test('the expanded groups are the table expanded state, so a saved view keeps them', async function (assert) {
    const source = peopleSource(30)
    source.auto = true
    const host = LatticeGrid.stateHost()
    const rows = ServerRowModel.forGrid({ source, blockSize: 20 })
    await render(
      <template>
        <LatticeGrid
          @rowModel={{rows}}
          @features={{expandingFeatures}}
          @initialState={{byTeam}}
          @stateHost={{host}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = people()
    await groupRows(grid)
    await grid.cell(0, 'team').toggleGroup()
    await until(async () => (await textAt(grid, 1, 'name')) === 'Person 2')
    const saved = gridState(renderedTable(host))
    assert.deepEqual(
      saved.expanded,
      { 'group:["blue"]': true },
      'the table holds the expanded group',
    )

    // The saved view goes on the new table after its first render, before the first paint.
    const restored = LatticeGrid.stateHost()
    restored.onTable(table => applyGridState(table, saved))
    const source2 = peopleSource(30)
    source2.auto = true
    const rows2 = ServerRowModel.forGrid({ source: source2, blockSize: 20 })
    await render(
      <template>
        <LatticeGrid
          @rowModel={{rows2}}
          @features={{expandingFeatures}}
          @initialState={{byTeam}}
          @stateHost={{restored}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await until(async () => (await textAt(grid, 1, 'name')) === 'Person 2')
    await grid.cell(0, 'team').isExpanded().should.be.true()
    await grid.rowCount().should.equal(13)

    await grid.cell(0, 'team').toggleGroup()
    assert.deepEqual(
      gridState(renderedTable(restored)).expanded,
      {},
      'a collapse writes the table state',
    )
    await grid.rowCount().should.equal(3)
    await a11yAuditChecked()
  })

  test('the grand total is a row pinned to the bottom, and pivot columns go under their keys', async function (assert) {
    const source = peopleSource(30)
    source.auto = true
    const sum = { column: 'salary', fn: 'sum' } as const
    const rows = ServerRowModel.forGrid({
      source,
      blockSize: 20,
      aggregate: [sum],
      pivot: { by: ['team'], values: [sum] },
    })
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeGrid
            @rowModel={{rows}}
            @features={{serverFeatures}}
            @initialState={{byTeam}}
            @label="People"
            @rowHeight={{ROW_H}}
            as |g|
          >
            <PersonColumns @g={{g}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = people()
    await until(
      async () => (await grid.totalRow()) !== null && (await grid.headerRowCount()) === 2,
      { message: 'the total row and the pivot headers' },
    )
    const pivot = (team: string) => JSON.stringify([team, 'sum(salary)'])

    // Three columns and three pivot columns.
    await grid.columnCount().should.equal(6)
    // A header group for each pivot key.
    await grid.groupHeaderLabels().should.eql(['blue', 'green', 'red'])
    await grid.header(pivot('blue')).labelText().should.equal('sum(salary)')
    await until(async () => (await textAt(grid, 0, pivot('blue'))) !== undefined)
    // The pivot cell of the blue group.
    await grid.cell(0, pivot('blue')).text().should.equal('10155')
    // No green rows in the blue group.
    await grid.cell(0, pivot('green')).text().should.equal('')

    // Three groups; two header rows and the total row are not data rows.
    await grid.rowCount().should.equal(3)
    // The total row is in the footer row group, after the three groups.
    const total = await grid.totalRow()
    assert.strictEqual(total?.rowIndex, 6)
    // The label is in the first column.
    assert.strictEqual(total?.cells[(await grid.columnIds())[0]!], 'Total')
    assert.strictEqual(total?.cells['salary'], '30435')
    const footer = find('.lt-footer')!.getBoundingClientRect()
    const scroller = find('.lt-scroller')!.getBoundingClientRect()
    assert.true(footer.bottom <= scroller.bottom + 0.5, 'the total row is in view')
    await a11yAuditChecked()
  })

  test('a pivot change keeps a column that the app added after the model', async function () {
    const source = peopleSource(30)
    source.auto = true
    const sum = { column: 'salary', fn: 'sum' } as const
    const rows = ServerRowModel.forGrid({
      source,
      blockSize: 20,
      aggregate: [sum],
      pivot: { by: ['team'], values: [sum] },
    })
    class App {
      @tracked double = false
    }
    const app = new App()
    const doubled = (p: Person) => p.salary * 2
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeGrid
            @rowModel={{rows}}
            @features={{serverFeatures}}
            @initialState={{byTeam}}
            @stateHost={{host}}
            @label="People"
            @rowHeight={{ROW_H}}
            as |g|
          >
            <PersonColumns @g={{g}} />
            {{#if app.double}}
              <g.Column @id="double" @label="Double" @value={{doubled}} />
            {{/if}}
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = people()
    await until(async () => (await grid.headerRowCount()) === 2, { message: 'the pivot headers' })
    await grid.columnCount().should.equal(6)

    // The app adds a column after the row model: the model must not keep a copy of the columns.
    app.double = true
    await settled()
    // The new column and the three pivot columns.
    await grid.columnCount().should.equal(7)

    // A filter changes the pivot columns: one team is left.
    serverTable(host).setColumnFilters([{ id: 'team', value: ['blue'] }])
    await until(async () => (await grid.columnCount()) !== 7, { message: 'the new pivot columns' })
    // Four columns and one pivot column.
    await grid.columnCount().should.equal(5)
    // The column of the app stays.
    await grid.columnIds().should.include('double')
    await a11yAuditChecked()
  })

  test('the total row stays at the bottom of the view while the rows scroll', async function (assert) {
    const source = peopleSource(300)
    source.auto = true
    const rows = ServerRowModel.forGrid({
      source,
      blockSize: 100,
      aggregate: [{ column: 'salary', fn: 'sum' }],
    })
    await render(
      <template>
        <div style="block-size: 300px">
          <LatticeGrid
            @rowModel={{rows}}
            @features={{serverFeatures}}
            @label="People"
            @rowHeight={{ROW_H}}
            as |g|
          >
            <PersonColumns @g={{g}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = people('grid')
    await until(
      async () =>
        (await grid.totalRow()) !== null && (await textAt(grid, 0, 'name')) === 'Person 0',
      { message: 'the first rows and the total row' },
    )
    const scroller = find('.lt-scroller') as HTMLElement
    // The footer end in the scroller's own px (the test container is scaled).
    const footerEnd = () => {
      const view = scroller.getBoundingClientRect()
      const scale = view.height / scroller.offsetHeight
      return (find('.lt-footer')!.getBoundingClientRect().bottom - view.top) / scale
    }
    assert.true(
      Math.abs(footerEnd() - scroller.clientHeight) <= 1,
      'at the top, the total row is at the view end',
    )
    await scrollTo(scroller, 0, 3000)
    assert.true(
      Math.abs(footerEnd() - scroller.clientHeight) <= 1,
      'after a scroll, it is still there',
    )
    // 300 rows; the header row and the total row are not data rows.
    await grid.rowCount().should.equal(300)
    await a11yAuditChecked()
  })
})
