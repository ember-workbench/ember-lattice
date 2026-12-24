import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { render } from '@ember/test-helpers'
import { a11yAuditChecked } from 'docs-app/tests/helpers/a11y-audit-checked'
import { createQuery, role, testId } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { ListHarness } from '@ember-lattice/test-support'
import SurfacesListDiff from 'docs-app/examples/surfaces-list-diff'

module('Example | surfaces-list-diff', function (hooks) {
  setupRenderingTest(hooks)

  test('the buttons scroll a file to the top; a scroll of the user sets the file', async function (assert) {
    await render(<template><SurfacesListDiff /></template>)
    const list = ListHarness.named(ember(), 'Diff', 'list')
    const status = createQuery(ember(), [], testId('diff-status'))
    const next = createQuery(ember(), [], role('button', { name: 'Next file' }))
    const previous = createQuery(ember(), [], role('button', { name: 'Previous file' }))
    assert.strictEqual(await list.firstVisibleItemId(), 'f0')

    // The handle scrolls the file row to the top. The rows on the way have their own estimates.
    await next.click()
    await next.click()
    await next.click()
    assert.strictEqual(await list.firstVisibleItemId(), 'f3', 'file 4 is at the top')
    assert.strictEqual(await status.text(), 'File 4 of 30 is at the top.')

    // The harness scrolls as a user does: at the end of the scroll, the list calls @onUserScroll.
    await list.scrollToItem('f8-2')
    assert.strictEqual(await status.text(), 'File 9 of 30 is at the top.')
    await previous.click()
    assert.strictEqual(await list.firstVisibleItemId(), 'f7', 'Previous file goes from file 9')
    await a11yAuditChecked()
  })
})
