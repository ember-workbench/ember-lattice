// LatticeGrid: in development, one warning for full cell components on a very large grid
// (plan section 4.6, ADR 0002). Rule: a full cell column on a grid of more than 100,000 rows.
// A production Ember has a no-op `warn`. The `test` script builds with a production Ember, so
// there the test expects no warning; a build with NODE_ENV=development checks the warning.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, scrollTo } from '@ember/test-helpers'
import { warn } from '@ember/debug'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { BadgeCell } from 'test-app/grid/demo-grid'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'

/** The console warnings that `fn` causes. */
async function warningsOf(fn: () => Promise<void>) {
  const found: string[] = []
  const original = console.warn
  console.warn = (...args: unknown[]) => found.push(args.map(String).join(' '))
  try {
    await fn()
  } finally {
    console.warn = original
  }
  return found.filter(text => text.includes('LatticeGrid'))
}

module('Grid | dev warning', function (hooks) {
  setupRenderingTest(hooks)

  test('in development, warns once for a full cell column on a grid of more than 100,000 rows', async function (assert) {
    const data = demoRows(100_001)
    const columnArgs = { 1: { cell: BadgeCell } }
    const warnings = await warningsOf(async () => {
      await render(
        <template>
          <LatticeGrid
            @data={{data}}
            @getRowId={{demoRowId}}
            @label="Orders"
            @rowHeight={{32}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{3}} @columnArgs={{columnArgs}} />
          </LatticeGrid>
        </template>,
      )
      await scrollTo('.lt-scroller', 0, 50_000)
    })
    const probe = async () => warn('LatticeGrid: probe', false, { id: 'test.probe' })
    const live = (await warningsOf(probe)).length === 1
    if (live) {
      assert.strictEqual(warnings.length, 1, warnings.join('\n'))
      assert.true(warnings[0]?.includes('c1'), 'the warning names the column')
    } else {
      assert.deepEqual(warnings, [], 'a production Ember has no warning')
    }
    await a11yAuditChecked()
  })

  test('no warning for 100,000 rows, or for cheap cells only', async function (assert) {
    const full = demoRows(100_000)
    const fullArgs = { 1: { cell: BadgeCell } }
    const cheap = demoRows(200_000)
    const cheapArgs = { 1: { cell: BadgeCell, cellKind: 'cheap' as const } }
    const warnings = await warningsOf(async () => {
      await render(
        <template>
          <LatticeGrid
            @data={{full}}
            @getRowId={{demoRowId}}
            @label="Full"
            @rowHeight={{32}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{3}} @columnArgs={{fullArgs}} />
          </LatticeGrid>
          <LatticeGrid
            @data={{cheap}}
            @getRowId={{demoRowId}}
            @label="Cheap"
            @rowHeight={{32}}
            as |g|
          >
            <DemoColumns @g={{g}} @count={{3}} @columnArgs={{cheapArgs}} />
          </LatticeGrid>
        </template>,
      )
    })
    assert.deepEqual(warnings, [])
    await a11yAuditChecked()
  })
})
