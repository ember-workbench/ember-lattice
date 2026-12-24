import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { render, waitUntil } from '@ember/test-helpers'
import { a11yAuditChecked } from 'docs-app/tests/helpers/a11y-audit-checked'
import { ember } from '@harnessed-ts/ember'
import { SheetHarness } from '@ember-lattice/test-support'
import SurfacesSheet from 'docs-app/examples/surfaces-sheet'
import { until } from 'docs-app/tests/helpers/until'

module('Example | surfaces-sheet', function (hooks) {
  setupRenderingTest(hooks)

  test('IronCalc computes the totals; an edit changes the sum', async function (assert) {
    await render(<template><SurfacesSheet /></template>)
    // `named` finds the sheet by the accessible name of its grid. A cell is an A1 ref.
    const sheet = SheetHarness.named(ember(), 'Orders')
    await waitUntil(
      async () => (await sheet.count()) === 1 && (await sheet.text('D7')) === '810.75',
      {
        timeout: 20000,
      },
    )
    assert.strictEqual(await sheet.grid.self.attribute('data-lt-preset'), 'sheet')
    const labels = (await sheet.grid.headers().self.texts()).map(label => label.trim())
    assert.deepEqual(labels.slice(1, 5), ['A', 'B', 'C', 'D'])
    assert.strictEqual(await sheet.text('D2'), '120.00', 'D2 is B2 times C2')

    // Ada orders 5, not 3: D2 and the sum change.
    await sheet.edit('C2', '5')
    await until(async () => (await sheet.text('D7')) === '890.75', { timeout: 10000 })
    assert.strictEqual(await sheet.text('D2'), '200.00')
    await a11yAuditChecked()
  })
})
