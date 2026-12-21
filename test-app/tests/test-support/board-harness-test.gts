// BoardHarness drives a real LatticeBoard. It reads only the DOM and the ARIA of
// docs/prd/2026-12-01-m3-list-board-contract/index.html, section 2.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { BoardHarness } from '@ember-lattice/test-support'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'
import {
  DeclaredIssueBoard,
  DeclaredSwimlaneIssueBoard,
  EngineIssueBoard,
  GapIssueBoard,
  GapSwimlaneIssueBoard,
  IssueBoard,
  SwimlaneIssueBoard,
  makeIssues,
  makeOwnedIssues,
} from 'test-app/board/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

install(QUnit)

// The same tests run on a board in the engine form (`@lanes`, `@laneLabel`) and on a board in the
// template form (`<b.Lane>`, `<b.Card>`): the harness reads the same DOM.
for (const [form, Board] of [
  ['engine form', EngineIssueBoard],
  ['template form', DeclaredIssueBoard],
] as const) {
  module(`Test support | BoardHarness | ${form}`, function (hooks) {
    setupRenderingTest(hooks)

    test('reads the lanes and the cards; moves a card by pointer and by keyboard', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      await assert.harness(BoardHarness.named(ember(), 'Issues')).isPresent()
      await assert.harness(BoardHarness.named(ember(), 'Other')).isAbsent()
      const board = BoardHarness.named(ember(), 'Issues')
      assert.deepEqual(await board.lanes(), ['todo', 'doing', 'done'])
      assert.deepEqual(await board.cardsIn('todo'), ['todo-0', 'todo-1', 'todo-2'])
      const doing = await board.lane('doing')
      assert.strictEqual(await doing.itemCount(), 3, 'lane() gives the ListHarness of the lane')

      await board.drag('todo-0', 'doing', 1)
      assert.deepEqual(data.calls.at(-1), {
        id: 'todo-0',
        toLane: 'doing',
        toIndex: 1,
        fromLane: 'todo',
      })
      assert.deepEqual(await board.cardsIn('doing'), ['doing-0', 'todo-0', 'doing-1', 'doing-2'])
      assert.strictEqual(await board.announcement(), 'Dropped To do 0 in Doing, position 2 of 4.')

      await board.drag('todo-1', 'todo', 1)
      assert.deepEqual(await board.cardsIn('todo'), ['todo-2', 'todo-1'], 'a drag down in a lane')

      await board.keyboardMove('done-0', [' ', 'ArrowDown', 'ArrowLeft', ' '])
      assert.deepEqual(data.calls.at(-1)?.toLane, 'doing')
      assert.true((await board.cardsIn('doing')).includes('done-0'))
      assert.true((await board.announcement()).startsWith('Dropped Done 0 in Doing'))
      await a11yAuditChecked()
    })

    test('press, focusedCard, pickedUpCard and cardIndex follow a keyboard move', async function () {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      const board = BoardHarness.named(ember(), 'Issues')
      await board.focusedCard.should.be.null()
      await board.pickedUpCard.should.be.null()
      await board.isDragging.should.be.false()
      await board.liveRegion().should.eql({ live: 'assertive', hidden: true })
      await board.cardIndex('todo-1').should.equal(1)
      await board.keyboardMove('todo-0', [' '])
      await board.pickedUpCard.should.equal('todo-0')
      await board.press('ArrowDown')
      await board.focusedCard.should.equal('todo-0')
      await board.cardIndex('todo-0').should.equal(1)
      await board.press('Escape')
      await board.pickedUpCard.should.be.null()
      await board.cardIndex('todo-0').should.equal(0)
      await a11yAuditChecked()
    })

    test('markup, isFirstInParent, laneHeading and a started drag with its preview', async function () {
      const data = new IssueBoard(makeIssues(2))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <div><Board @data={{data}} @label="Issues" /></div>
        </template>,
      )
      const board = BoardHarness.named(ember(), 'Issues')
      await board.isFirstInParent().should.be.true()
      await board.markup().should.include('data-lane="todo"')
      await board.markup().should.not.match(/<!--|ember\d/)
      await board.laneHeading('done').should.eql({ role: 'heading', labelsLane: true })
      await board.dragPreview().should.be.null()
      await board.startDrag('todo-1')
      await board.dragPreview().should.equal('To do 1')
      await board.endDrag()
      await board.dragPreview().should.be.null()
      await a11yAuditChecked()
    })

    test('laneTitle reads the heading of a lane, with its count', async function (assert) {
      const data = new IssueBoard(makeIssues(2))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      const board = BoardHarness.named(ember(), 'Issues')
      assert.strictEqual(await board.laneTitle('todo'), 'To do 2')
      await board.keyboardMove('todo-0', [' ', 'ArrowRight', ' '])
      assert.strictEqual(await board.laneTitle('todo'), 'To do 1')
      assert.strictEqual(await board.laneTitle('doing'), 'Doing 3')
      await assert.rejects(board.laneTitle('nope'), /no lane "nope"/)
      await a11yAuditChecked()
    })
  })
}

// The same test on a swimlane board in the engine form and in the template form.
for (const [form, Board] of [
  ['engine form', SwimlaneIssueBoard],
  ['template form', DeclaredSwimlaneIssueBoard],
] as const) {
  module(`Test support | BoardHarness | swimlanes | ${form}`, function (hooks) {
    setupRenderingTest(hooks)

    test('reads the swimlanes and the cells; moves a card to another swimlane', async function (assert) {
      const data = new IssueBoard(makeOwnedIssues(2))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      const board = BoardHarness.named(ember(), 'Issues')
      assert.deepEqual(await board.swimlanes(), ['ann', 'bob'])
      assert.deepEqual(await board.lanes(), ['todo', 'doing', 'done'], 'each lane key one time')
      assert.strictEqual(await board.swimlaneTitle('bob'), 'Bob 6')
      assert.strictEqual(await board.laneTitle('doing', 'bob'), 'Doing 2')
      assert.deepEqual(await board.cardsIn('todo', 'bob'), ['bob-todo-0', 'bob-todo-1'])
      assert.deepEqual(
        await board.cardsIn('todo'),
        ['ann-todo-0', 'ann-todo-1'],
        'the first swimlane',
      )
      const cell = await board.lane('done', 'bob')
      assert.strictEqual(await cell.itemCount(), 2, 'lane() gives the ListHarness of the cell')

      await board.drag('ann-todo-0', 'doing', 1, 'bob')
      assert.deepEqual(data.calls.at(-1), {
        id: 'ann-todo-0',
        toLane: 'doing',
        toIndex: 1,
        fromLane: 'todo',
        toSwimlane: 'bob',
        fromSwimlane: 'ann',
      })
      assert.deepEqual(await board.cardsIn('doing', 'bob'), [
        'bob-doing-0',
        'ann-todo-0',
        'bob-doing-1',
      ])
      assert.strictEqual(
        await board.announcement(),
        'Dropped Ann To do 0 in Doing, Bob, position 2 of 3.',
      )

      await board.keyboardMove('bob-done-0', [' ', 'ArrowUp', ' '])
      assert.deepEqual(await board.cardsIn('done', 'ann'), [
        'ann-done-0',
        'ann-done-1',
        'bob-done-0',
      ])
      await assert.rejects(board.swimlaneTitle('nope'), /no swimlane "nope"/)
      await assert.rejects(board.cardsIn('todo', 'nope'), /no lane "todo" in the swimlane "nope"/)
      await a11yAuditChecked()
    })
  })
}

module('Test support | BoardHarness | the drop place and the drag hooks', function (hooks) {
  setupRenderingTest(hooks)

  test('reads the hooks of a drag with the drop line', async function (assert) {
    const data = new IssueBoard(makeIssues(3))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <EngineIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const board = BoardHarness.named(ember(), 'Issues')
    await board.dropPlace().should.equal('line')
    await board.dragPhase().should.be.null()
    await board.previewState().should.be.null()
    await board.dragTilt().should.be.null()
    await board.dropTarget().should.be.null()
    await board.landedCard().should.be.null()
    await assert.rejects(board.moveDrag('doing', 1), /no drag started/)

    await board.startDrag('todo-0')
    await board.dragPhase().should.equal('dragging')
    await board.previewState().should.equal('lifted')
    await board.dragTilt().should.equal(0)
    await board.dropTarget().should.equal('todo')
    await board.dropSlot().should.be.null()
    await board.dragSource().should.be.null()
    await board.moveDrag('doing', 1)
    await board.dropTarget().should.equal('doing')
    await board.cardShift('doing-1').should.equal(0)
    await board.endDrag()
    await board.cardsIn('doing').should.eql(['doing-0', 'todo-0', 'doing-1', 'doing-2'])
    await board.landedCard().should.equal('todo-0')
    // `data-landed` goes away after a short time.
    const end = performance.now() + 2000
    while ((await board.landedCard()) !== null && performance.now() < end)
      await new Promise(resolve => setTimeout(resolve, 50))
    await board.landedCard().should.be.null()
    await board.dragPhase().should.be.null()
    await a11yAuditChecked()
  })

  test('reads the gap: the slot, the source card and the shift of the cards', async function (assert) {
    const data = new IssueBoard(makeIssues(3))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <GapIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const board = BoardHarness.named(ember(), 'Issues')
    await board.dropPlace().should.equal('gap')
    await board.dropSlot().should.be.null()
    await board.startDrag('todo-1')
    await board.dragSource().should.equal('todo-1')
    await board.dropSlot().should.eql({ lane: 'todo', swimlane: undefined, index: 1 })
    await board.cardShift('todo-2').should.equal(0)

    await board.moveDrag('todo', 2)
    await board.dropSlot().should.eql({ lane: 'todo', swimlane: undefined, index: 2 })
    assert.true((await board.cardShift('todo-2')) < 0, 'todo-2 moves up to the old place')
    await board.moveDrag('todo', 0)
    await board.dropSlot().should.eql({ lane: 'todo', swimlane: undefined, index: 0 })
    assert.true((await board.cardShift('todo-0')) > 0, 'todo-0 moves down from the gap')

    await board.moveDrag('done', 1)
    await board.dropTarget().should.equal('done')
    await board.dropSlot().should.eql({ lane: 'done', swimlane: undefined, index: 1 })
    assert.true((await board.cardShift('done-1')) > 0, 'done-1 moves down from the gap')
    await board.cardShift('done-0').should.equal(0)
    await board.endDrag()
    await board.dropSlot().should.be.null()
    await board.dragSource().should.be.null()
    await board.cardsIn('done').should.eql(['done-0', 'todo-1', 'done-1', 'done-2'])
    assert.deepEqual(data.calls.at(-1), {
      id: 'todo-1',
      toLane: 'done',
      toIndex: 1,
      fromLane: 'todo',
    })

    // `drag` works with the gap as it does with the drop line.
    await board.drag('done-2', 'done', 0)
    await board.cardsIn('done').should.eql(['done-2', 'done-0', 'todo-1', 'done-1'])
    await board.drag('done-2', 'done', 2)
    await board.cardsIn('done').should.eql(['done-0', 'todo-1', 'done-2', 'done-1'])
    await a11yAuditChecked()
  })

  test('reads the slot of a board with swimlanes', async function () {
    const data = new IssueBoard(makeOwnedIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <GapSwimlaneIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const board = BoardHarness.named(ember(), 'Issues')
    await board.startDrag('ann-todo-0')
    await board.moveDrag('doing', 1, 'bob')
    await board.dropSlot().should.eql({ lane: 'doing', swimlane: 'bob', index: 1 })
    await board.endDrag()
    await board.cardsIn('doing', 'bob').should.eql(['bob-doing-0', 'ann-todo-0', 'bob-doing-1'])
    await a11yAuditChecked()
  })
})
