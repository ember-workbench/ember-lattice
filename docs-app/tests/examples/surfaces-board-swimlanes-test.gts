import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { render } from '@ember/test-helpers'
import { a11yAuditChecked } from 'docs-app/tests/helpers/a11y-audit-checked'
import { ember } from '@harnessed-ts/ember'
import { BoardHarness } from '@ember-lattice/test-support'
import SurfacesBoardSwimlanes from 'docs-app/examples/surfaces-board-swimlanes'

module('Example | surfaces-board-swimlanes', function (hooks) {
  setupRenderingTest(hooks)

  test('one swimlane for each region; a card moves to another region', async function (assert) {
    await render(<template><SurfacesBoardSwimlanes /></template>)
    const board = BoardHarness.named(ember(), 'Orders by status and region')
    await assert.harness(board).isPresent()
    assert.deepEqual(await board.swimlanes(), ['North', 'South', 'East', 'West'])
    assert.deepEqual(await board.lanes(), ['new', 'packed', 'shipped'])
    assert.strictEqual(await board.swimlaneTitle('North'), 'North 3')
    assert.deepEqual(await board.cardsIn('new', 'North'), ['1'])

    await board.keyboardMove('1', [' ', 'ArrowDown', ' '])
    assert.deepEqual(await board.cardsIn('new', 'South'), ['1', '10'])
    assert.strictEqual(await board.swimlaneTitle('South'), 'South 4')
    assert.strictEqual(
      await board.announcement(),
      'Dropped Order 1 in New, South, position 1 of 2.',
    )

    await board.drag('5', 'shipped', 0, 'East')
    assert.deepEqual(await board.cardsIn('shipped', 'East'), ['5', '3'])
    await a11yAuditChecked()
  })
})
