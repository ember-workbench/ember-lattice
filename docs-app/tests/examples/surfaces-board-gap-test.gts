import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { render, settled } from '@ember/test-helpers'
import { a11yAuditChecked } from 'docs-app/tests/helpers/a11y-audit-checked'
import { ember } from '@harnessed-ts/ember'
import { BoardHarness } from '@ember-lattice/test-support'
import SurfacesBoardGap from 'docs-app/examples/surfaces-board-gap'

module('Example | surfaces-board-gap', function (hooks) {
  setupRenderingTest(hooks)

  test('the cards open a gap at the drop place; the card lands after the put-down', async function (assert) {
    await render(<template><SurfacesBoardGap /></template>)
    const board = BoardHarness.named(ember(), 'Orders, with a gap')
    await assert.harness(board).isPresent()
    await board.dropPlace().should.equal('gap')

    // The source card leaves the flow of its lane, and a slot is at its place.
    await board.startDrag('1')
    await board.dragSource().should.equal('1')
    await board.previewState().should.equal('lifted')
    await board.dropSlot().should.eql({ lane: 'new', swimlane: undefined, index: 0 })

    // The cards of the Packed lane move down to open a gap at the drop place.
    await board.moveDrag('packed', 0)
    await board.dropTarget().should.equal('packed')
    await board.dropSlot().should.eql({ lane: 'packed', swimlane: undefined, index: 0 })
    assert.true((await board.cardShift('2')) > 0, 'the first card of Packed is below the gap')

    // The put-down has a transition in the styles of the example: the board commits after it.
    await board.endDrag()
    await settled()
    await board.cardsIn('packed').should.eql(['1', '2', '5'])
    await board.landedCard().should.equal('1')
    await board.dropSlot().should.be.null()
    assert.strictEqual(await board.announcement(), 'Dropped Order 1 in Packed, position 1 of 3.')
    await a11yAuditChecked()
  })
})
