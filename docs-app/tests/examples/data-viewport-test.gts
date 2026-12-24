import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { until } from 'docs-app/tests/helpers/until'
import { find, render } from '@ember/test-helpers'
import { a11yAuditChecked } from 'docs-app/tests/helpers/a11y-audit-checked'
import { createQuery, testId } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import DataViewport from 'docs-app/examples/data-viewport'

module('Example | data-viewport', function (hooks) {
  setupRenderingTest(hooks)

  test('a pushed change updates the row in place', async function (assert) {
    await render(<template><DataViewport /></template>)
    const grid = GridHarness.named(ember(), 'Live orders')
    const total = grid.cell(0, 'total')
    const reads = (text: string) => async () =>
      (await total.self.count()) === 1 && (await total.text()) === text
    await until(reads('$120'), { message: 'the first total' })
    await grid.rowCount().should.equal(1000)
    // A harness reads ARIA, not element identity, so this check finds the row element itself.
    const row = find('.lt-row[aria-rowindex="2"]')

    await createQuery(ember(), [], testId('tick')).click()
    await until(reads('$125'), { message: 'the pushed total' })
    assert.strictEqual(find('.lt-row[aria-rowindex="2"]'), row, 'the same row element')
    await a11yAuditChecked()
  })
})
