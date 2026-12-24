// LatticeGrid: sorting by a header click, Shift+click and Enter, with `aria-sort`.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import { demoTable } from 'test-app/grid/table-of'

const grid = () => GridHarness.named(ember(), 'Orders')
const header = (id: string) => grid().header(`Column ${id.slice(1)}`)

module('Grid | sorting', function (hooks) {
  setupRenderingTest(hooks)

  test('a header click sorts, and aria-sort shows the direction, with no write during render', async function (assert) {
    const rows = demoRows(50)
    const errors: string[] = []
    const onError = (event: ErrorEvent) => errors.push(event.message)
    window.addEventListener('error', onError)
    try {
      await render(
        <template>
          <LatticeGrid
            @data={{rows}}
            @getRowId={{demoRowId}}
            @label="Orders"
            @rowHeight={{32}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{3}} />
          </LatticeGrid>
        </template>,
      )
      await header('c0').sort.should.equal('none')
      // The engine sorts a number column descending first.
      await header('c0').toggleSort()
      await header('c0').sort.should.equal('descending')
      // The rows render in the new order.
      await grid().cell(0, 'c0').text.should.equal('49')
      await header('c0').toggleSort()
      await header('c0').sort.should.equal('ascending')
      await grid().cell(0, 'c0').text.should.equal('0')
    } finally {
      window.removeEventListener('error', onError)
    }
    assert.false(
      errors.some(message => message.includes('You attempted to update')),
      'no backtracking error',
    )
    await a11yAuditChecked()
  })

  test('Shift+click adds a column to the sort', async function (assert) {
    const rows = demoRows(20)
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <LatticeGrid
          @data={{rows}}
          @getRowId={{demoRowId}}
          @stateHost={{host}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    const table = demoTable(host)
    await header('c1').toggleSort()
    await header('c2').toggleSort({ shiftKey: true })
    assert.deepEqual(
      table.atoms.sorting.get().map(s => s.id),
      ['c1', 'c2'],
    )
    await header('c1').sort.should.equal('ascending')
    await header('c2').sort.should.equal('ascending')
    await header('c0').toggleSort()
    assert.deepEqual(
      table.atoms.sorting.get().map(s => s.id),
      ['c0'],
      'a click with no Shift sorts by one column',
    )
    await a11yAuditChecked()
  })

  test('Enter on a header toggles the sort', async function () {
    const rows = demoRows(20)
    await render(
      <template>
        <LatticeGrid
          @data={{rows}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    await header('c0').press('Enter')
    // A number column sorts descending first.
    await header('c0').sort.should.equal('descending')
    await grid().tabStopCount.should.equal(1)
    // The header is the active cell.
    await header('c0').isActive.should.be.true()
    await a11yAuditChecked()
  })
})
