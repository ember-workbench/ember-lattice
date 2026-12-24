import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { until } from 'docs-app/tests/helpers/until'
import { render } from '@ember/test-helpers'
import { a11yAuditChecked } from 'docs-app/tests/helpers/a11y-audit-checked'
import { ember } from '@harnessed-ts/ember'
import { SheetHarness } from '@ember-lattice/test-support'
import CollabSheet from 'docs-app/examples/demos-collab-sheet'

/** Two users on one doc, as two windows are. Each test has its own doc. */
async function twoUsers(assert: Assert, link: 'shared' | 'broadcast') {
  const docId = `test-${link}-${crypto.randomUUID()}`
  await render(
    <template>
      <CollabSheet @docId={{docId}} @name='Ada' @label='Ada budget' @link={{link}} />
      <CollabSheet @docId={{docId}} @name='Grace' @label='Grace budget' @link={{link}} />
    </template>,
  )
  const ada = SheetHarness.named(ember(), 'Ada budget')
  const grace = SheetHarness.named(ember(), 'Grace budget')
  await ada.self.waitFor('visible', { timeout: 20000 })
  await grace.self.waitFor('visible', { timeout: 20000 })
  await until(async () => (await grace.text('D8')) === '12,752.00', {
    timeout: 20000,
    message: 'the SUM from the server',
  })

  // Ada changes a count. The server recalcs, and Grace sees the new sum.
  await ada.edit('C2', '5')
  await until(async () => (await grace.text('D8')) === '14,202.00', {
    timeout: 10000,
    message: 'the new SUM in the other window',
  })
  assert.strictEqual(await grace.text('C2'), '5')

  // Ada drags the edge of column B. Grace sees the new width while the drag goes on and after.
  await ada.resizeColumn('B', 180, 5)
  await until(async () => (await grace.columnWidth('B')) === 180, {
    timeout: 10000,
    message: 'the new width of column B in the other window',
  })

  // Ada's cursor shows in Grace's sheet, with her name.
  await ada.select('B3')
  await until(async () => (await grace.peerAt('B3')).cursor === 'Ada', {
    timeout: 10000,
    message: 'the cursor of Ada',
  })
  const users = await grace.otherUsers()
  assert.strictEqual(users.length, 1, 'Grace sees one other user')
  assert.true(users[0]!.startsWith('Ada'), users[0])
}

module('Example | demos-collab-sheet', function (hooks) {
  setupRenderingTest(hooks)

  test('two users in a SharedWorker see the formulas and the cursors of each other', async function (assert) {
    await twoUsers(assert, 'shared')
    await a11yAuditChecked()
  })

  test('without SharedWorker, a leader page runs the server and the others use a BroadcastChannel', async function (assert) {
    await twoUsers(assert, 'broadcast')
    await a11yAuditChecked()
  })
})
