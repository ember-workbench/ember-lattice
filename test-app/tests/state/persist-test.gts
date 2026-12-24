// @ember-lattice/state with a real table, the real URL and localStorage, and the Grid.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import {
  applyGridState,
  decodeState,
  encodeState,
  gridState,
  localStore,
  persistGridState,
  urlStore,
} from '@ember-lattice/state'
import type { StateStore } from '@ember-lattice/state'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows, makeTable } from 'test-app/grid/fixtures'
import FullColumns from 'test-app/state/full-columns'
import { FULL_ROWS, everyKey, fullFeatures, fullRowId } from 'test-app/state/fixtures'
import { fullTable } from 'test-app/grid/table-of'

const KEY = 'orders'
const quiet = { warn: () => {} }
const param = () => new URL(location.href).searchParams.get(KEY)

// QUnit and testem keep their own state in the runner URL, so each test puts it back.
function keepUrl(hooks: NestedHooks) {
  let href = ''
  hooks.beforeEach(() => void (href = location.href))
  hooks.afterEach(() => history.replaceState(history.state, '', href))
}

module('State | persist', function (hooks) {
  setupRenderingTest(hooks)
  keepUrl(hooks)

  test('a reload restores every state key from the URL', async function (assert) {
    const before = LatticeGrid.stateHost()
    const first = persistGridState(before, { key: KEY, stores: [urlStore(quiet)], ...quiet })
    await render(
      <template>
        <LatticeGrid
          @data={{FULL_ROWS}}
          @getRowId={{fullRowId}}
          @features={{fullFeatures}}
          @stateHost={{before}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <FullColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    applyGridState(fullTable(before), everyKey)
    await first.flush()
    first.stop()
    assert.ok(param(), 'the URL has the state param')
    assert.deepEqual(decodeState(param()!), everyKey, 'the param holds only the changed keys')
    const saved = gridState(fullTable(before))

    const after = LatticeGrid.stateHost()
    const second = persistGridState(after, { key: KEY, stores: [urlStore(quiet)], ...quiet })
    await render(
      <template>
        <LatticeGrid
          @data={{FULL_ROWS}}
          @getRowId={{fullRowId}}
          @features={{fullFeatures}}
          @stateHost={{after}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <FullColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    assert.deepEqual(gridState(fullTable(after)), saved, 'each key is back')
    second.stop()
    await a11yAuditChecked()
  })

  test('a reload restores every state key from localStorage', async function (assert) {
    const store = localStore({ prefix: 'lattice-test:', ...quiet })
    try {
      const before = LatticeGrid.stateHost()
      const first = persistGridState(before, { key: KEY, stores: [store], ...quiet })
      await render(
        <template>
          <LatticeGrid
            @data={{FULL_ROWS}}
            @getRowId={{fullRowId}}
            @features={{fullFeatures}}
            @stateHost={{before}}
            @label="Orders"
            @rowHeight={{32}}
            as |g|
          >
            <FullColumns @g={{g}} />
          </LatticeGrid>
        </template>,
      )
      applyGridState(fullTable(before), everyKey)
      await first.flush()
      first.stop()
      const saved = gridState(fullTable(before))
      const after = LatticeGrid.stateHost()
      const second = persistGridState(after, { key: KEY, stores: [store], ...quiet })
      await render(
        <template>
          <LatticeGrid
            @data={{FULL_ROWS}}
            @getRowId={{fullRowId}}
            @features={{fullFeatures}}
            @stateHost={{after}}
            @label="Orders"
            @rowHeight={{32}}
            as |g|
          >
            <FullColumns @g={{g}} />
          </LatticeGrid>
        </template>,
      )
      second.stop()
      assert.deepEqual(gridState(fullTable(after)), saved)
    } finally {
      localStorage.removeItem(`lattice-test:${KEY}`)
    }
    await a11yAuditChecked()
  })

  test('the URL wins over localStorage', async function (assert) {
    const local = localStore({ prefix: 'lattice-test:', ...quiet })
    local.save(KEY, { v: 1, grouping: ['a'] })
    history.replaceState(history.state, '', `?${KEY}=${encodeState({ v: 1, grouping: ['b'] })}`)
    try {
      const host = LatticeGrid.stateHost()
      const persist = persistGridState(host, {
        key: KEY,
        stores: [urlStore(quiet), local],
        ...quiet,
      })
      await render(
        <template>
          <LatticeGrid
            @data={{FULL_ROWS}}
            @getRowId={{fullRowId}}
            @features={{fullFeatures}}
            @stateHost={{host}}
            @label="Orders"
            @rowHeight={{32}}
            as |g|
          >
            <FullColumns @g={{g}} />
          </LatticeGrid>
        </template>,
      )
      persist.stop()
      assert.deepEqual(fullTable(host).atoms.grouping.get(), ['b'])
    } finally {
      localStorage.removeItem(`lattice-test:${KEY}`)
    }
    await a11yAuditChecked()
  })
})

module('State | persist with the Grid', function (hooks) {
  setupRenderingTest(hooks)
  keepUrl(hooks)

  test('a sort from the URL renders, and a header click saves to the URL, with no write during render', async function (assert) {
    // The engine form: persistGridState(table) with @table. The next module has the host form.
    history.replaceState(
      history.state,
      '',
      `?${KEY}=${encodeState({ v: 1, sorting: [{ id: 'c0', desc: false }] })}`,
    )
    const table = makeTable({ rowCount: 20, colCount: 3 })
    const persist = persistGridState(table, {
      key: KEY,
      stores: [urlStore(quiet)],
      wait: 0,
      ...quiet,
    })
    const errors: string[] = []
    const onError = (event: ErrorEvent) => errors.push(event.message)
    window.addEventListener('error', onError)
    try {
      await render(
        <template><LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} /></template>,
      )
      await GridHarness.named(ember(), 'Orders').header('c0').sort().should.equal('ascending')

      await GridHarness.named(ember(), 'Orders').header('c1').toggleSort()
      await persist.flush()
      assert.deepEqual(decodeState(param()!)?.sorting, gridState(table).sorting)
      assert.strictEqual(gridState(table).sorting?.[0]?.id, 'c1', 'the URL follows the click')
    } finally {
      window.removeEventListener('error', onError)
      persist.stop()
    }
    assert.false(
      errors.some(message => message.includes('You attempted to update')),
      'no backtracking error',
    )
    await a11yAuditChecked()
  })

  test('an async view applies after the first render, with no backtracking error', async function () {
    const rows = demoRows(20)
    const host = LatticeGrid.stateHost()
    const server: StateStore = {
      load: async () => ({ v: 1, sorting: [{ id: 'c2', desc: true }] }),
      save: () => {},
    }
    const persist = persistGridState(host, { key: KEY, stores: [server], ...quiet })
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
    await persist.ready
    await settled()
    await GridHarness.named(ember(), 'Orders').header('c2').sort().should.equal('descending')
    persist.stop()
    await a11yAuditChecked()
  })
})

module('State | persist with a template-form grid', function (hooks) {
  setupRenderingTest(hooks)
  keepUrl(hooks)

  test('persistGridState(host) restores the URL state before the first paint, and saves a click', async function (assert) {
    history.replaceState(
      history.state,
      '',
      `?${KEY}=${encodeState({ v: 1, sorting: [{ id: 'total', desc: true }] })}`,
    )
    const host = LatticeGrid.stateHost()
    const persist = persistGridState(host, {
      key: KEY,
      stores: [urlStore(quiet)],
      wait: 0,
      ...quiet,
    })
    const data = Array.from({ length: 5 }, (_, i) => ({ id: `o${i}`, customer: `C${i}`, total: i }))
    const errors: string[] = []
    const onError = (event: ErrorEvent) => errors.push(event.message)
    window.addEventListener('error', onError)
    try {
      await render(
        <template>
          <LatticeGrid @data={{data}} @stateHost={{host}} @label="Orders" @rowHeight={{32}} as |g|>
            <g.Column @id="customer" @label="Customer" @sortable={{true}} />
            <g.Column @id="total" @label="Total" @sortable={{true}} />
          </LatticeGrid>
        </template>,
      )
      assert.notStrictEqual(host.table, null, 'the handle has the table of the grid')
      await GridHarness.named(ember(), 'Orders').header('total').sort().should.equal('descending')
      await persist.ready

      await GridHarness.named(ember(), 'Orders').header('customer').toggleSort()
      await persist.flush()
      assert.strictEqual(decodeState(param()!)?.sorting?.[0]?.id, 'customer', 'the URL follows')
    } finally {
      window.removeEventListener('error', onError)
      persist.stop()
    }
    assert.false(
      errors.some(message => message.includes('You attempted to update')),
      'no backtracking error',
    )
    await a11yAuditChecked()
  })
})
