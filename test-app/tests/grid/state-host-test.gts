// LatticeGrid as the `GridStateHost` of @ember-lattice/state: the scroll offset and the active
// cell save with the table state, and a new grid restores them.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { until } from '../helpers/until.ts'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { persistGridState } from '@ember-lattice/state'
import type { GridState, StateStore } from '@ember-lattice/state'
import { makeTable } from 'test-app/grid/fixtures'

const KEY = 'orders'
const quiet = { warn: () => {} }

function memoryStore(): StateStore & { saved: Map<string, GridState> } {
  const saved = new Map<string, GridState>()
  return { saved, load: key => saved.get(key), save: (key, state) => void saved.set(key, state) }
}

const orders = () => GridHarness.named(ember(), 'Orders')

module('Grid | state host', function (hooks) {
  setupRenderingTest(hooks)

  test('the scroll offset and the active cell save, and a new grid restores them', async function (assert) {
    const store = memoryStore()
    const table = makeTable({ rowCount: 1000, colCount: 30 })
    const host = LatticeGrid.stateHost()
    const first = persistGridState(table, { key: KEY, stores: [store], host, wait: 0, ...quiet })
    await render(
      <template>
        <div style="block-size: 300px; inline-size: 400px">
          <LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} @stateHost={{host}} />
        </div>
      </template>,
    )
    await orders().scrollInline(600)
    await orders().scrollBlock(3200)
    await orders().cell(103, 'c7').click()
    await first.flush()
    first.stop()
    const saved = store.saved.get(KEY)
    assert.deepEqual(saved?.scroll, { top: 3200, left: 600 }, 'the scroll offset saves')
    assert.deepEqual(saved?.activeCell, { rowId: 'r103', columnId: 'c7' }, 'the active cell saves')

    await render(<template></template>)
    const table2 = makeTable({ rowCount: 1000, colCount: 30 })
    const host2 = LatticeGrid.stateHost()
    const second = persistGridState(table2, { key: KEY, stores: [store], host: host2, ...quiet })
    await render(
      <template>
        <div style="block-size: 300px; inline-size: 400px">
          <LatticeGrid @table={{table2}} @label="Orders" @rowHeight={{32}} @stateHost={{host2}} />
        </div>
      </template>,
    )
    await until(async () => (await orders().scrollTop()) === 3200)
    await settled()
    // The horizontal offset is back.
    await orders().scrollLeft().should.equal(600)
    // The active cell is back.
    await orders().cell(103, 'c7').isActive().should.be.true()
    second.stop()
    await a11yAuditChecked()
  })

  test('read gives the same keys before and after the grid renders', async function (assert) {
    const table = makeTable({ rowCount: 50, colCount: 3 })
    const host = LatticeGrid.stateHost()
    const before = host.read()
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} @stateHost={{host}} />
      </template>,
    )
    assert.deepEqual(host.read(), before, 'no change is seen before the user acts')
    let calls = 0
    const stop = host.subscribe(() => calls++)
    await orders().cell(1, 'c1').click()
    stop()
    assert.true(calls > 0, 'a new active cell tells the subscribers')
    assert.deepEqual(host.read().activeCell, { rowId: 'r1', columnId: 'c1' })
    await a11yAuditChecked()
  })
})
