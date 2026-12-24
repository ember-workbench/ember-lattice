// The infinite row model on LatticeGrid: blocks, skeleton rows, abort on fast scroll, retry,
// and transactions in place (plan 5.2).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, scrollTo, settled, waitUntil } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { until } from '../helpers/until.ts'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { InfiniteRowModel } from '@ember-lattice/data'
import PersonColumns from 'test-app/data/person-columns'
import { KeptModel, peopleSource, serverFeatures } from 'test-app/data/fixtures'
import { serverTable } from 'test-app/grid/table-of'

const ROW_H = 32
const SCROLLER = '.lt-scroller'
const grid = () => GridHarness.named(ember(), 'People')
/** The name in a body row (0-based), or null when the row is not rendered. */
const nameIn = (rowIndex: number) => grid().cellText(rowIndex, 'name')

function setup(count: number, options: { blockSize?: number; maxBlocks?: number } = {}) {
  const source = peopleSource(count)
  const kept = new KeptModel(InfiniteRowModel.forGrid({ source, blockSize: 50, ...options }))
  return { source, kept }
}

module('Data | infinite row model', function (hooks) {
  setupRenderingTest(hooks)

  test('shows skeleton rows, then the rows of the first block', async function (assert) {
    const { source, kept } = setup(1000)
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await waitUntil(() => source.pending.length > 0)
    // The count is not known yet.
    await grid().ariaRowCount().should.equal(-1)
    await grid().busyRows().should.include(0)
    await grid().cell(0, 'name').isLoading().should.be.true()
    await grid().cell(0, 'name').role().should.equal('gridcell')
    assert.deepEqual(source.requests[0]?.range, { start: 0, end: 50 })
    assert.true(source.requests[0]?.count, 'the first block asks for the count')

    source.resolveAll()
    await until(async () => (await nameIn(0)) === 'Person 0')
    await grid().ariaRowCount().should.equal(1001)
    await grid().busyRows().should.not.include(0)
    await nameIn(1).should.equal('Person 1')
    await a11yAuditChecked()
  })

  test('a scroll loads the block in view, and the LRU keeps maxBlocks blocks', async function (assert) {
    const { source, kept } = setup(1000, { maxBlocks: 2 })
    source.auto = true
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const model = kept.model
    await until(async () => (await nameIn(0)) === 'Person 0')
    for (const row of [300, 600, 900]) {
      await scrollTo(SCROLLER, 0, row * ROW_H)
      await until(async () => (await nameIn(row)) === `Person ${row}`)
    }
    await waitUntil(() => model.idle)
    assert.true(model.cache.blocks.size <= 2, `the cache has ${model.cache.blocks.size} blocks`)
    assert.false(model.cache.blocks.has(0), 'the first block is evicted')
    await a11yAuditChecked()
  })

  test('a fast scroll aborts the blocks that leave the view', async function (assert) {
    const { source, kept } = setup(5000)
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await waitUntil(() => source.pending.length > 0)
    source.resolveAll()
    await until(async () => (await nameIn(0)) === 'Person 0')
    for (const row of [1000, 2000, 3000, 4000]) {
      await scrollTo(SCROLLER, 0, row * ROW_H)
      await waitUntil(() => source.requests.some(r => 'start' in r.range && r.range.start >= row))
    }
    assert.true(source.aborted >= 3, `${source.aborted} requests were aborted`)
    source.resolveAll()
    await until(async () => (await nameIn(4000)) === 'Person 4000')
    // No skeleton rows stay in view.
    await grid().busyRows().should.eql([])
    await a11yAuditChecked()
  })

  test('a failed block shows failed rows, and retryFailed loads it again', async function () {
    const { source, kept } = setup(200)
    source.auto = true
    source.failures = 1
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const model = kept.model
    await until(async () => (await grid().failedRows()).length > 0)
    await grid().failedRows().should.include(0)
    await grid().busyRows().should.not.include(0)
    model.retryFailed()
    await until(async () => (await nameIn(0)) === 'Person 0')
    await grid().failedRows().should.eql([])
    await a11yAuditChecked()
  })

  test('a sort on a header sends a new request and shows the new order', async function (assert) {
    const host = LatticeGrid.stateHost()
    const { source, kept } = setup(300)
    source.auto = true
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @stateHost={{host}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await until(async () => (await nameIn(0)) === 'Person 0')
    serverTable(host).setSorting([{ id: 'salary', desc: true }])
    await until(async () => (await nameIn(0)) === 'Person 299')
    assert.deepEqual(source.requests.at(-1)?.sort, [{ column: 'salary', dir: 'desc' }])
    await a11yAuditChecked()
  })

  test('transactions update the rows in place', async function (assert) {
    const { source, kept } = setup(100)
    source.auto = true
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const model = kept.model
    await until(async () => (await nameIn(1)) === 'Person 1')
    // shortcut: a harness reads ARIA and text, not element identity, so this check reads the DOM.
    const row = document.querySelector('.lt-body .lt-row[aria-rowindex="3"]')
    model.applyTransaction({ v: 1, update: [{ id: 1, name: 'Ada', team: 'red', salary: 1 }] })
    await settled()
    await nameIn(1).should.equal('Ada')
    const same = document.querySelector('.lt-body .lt-row[aria-rowindex="3"]')
    assert.strictEqual(same, row, 'the same row element')

    const a = model.applyTransactionAsync({
      v: 1,
      update: [{ id: 2, name: 'Bo', team: 'red', salary: 1 }],
    })
    const b = model.applyTransactionAsync({
      v: 1,
      update: [{ id: 3, name: 'Cy', team: 'red', salary: 1 }],
    })
    // Async transactions wait for the frame.
    await nameIn(2).should.equal('Person 2')
    await Promise.all([a, b])
    await settled()
    await nameIn(2).should.equal('Bo')
    await nameIn(3).should.equal('Cy')
    await grid().busyRows().should.eql([])
    await a11yAuditChecked()
  })
})
