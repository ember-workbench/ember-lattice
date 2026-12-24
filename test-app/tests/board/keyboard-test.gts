// LatticeBoard: keyboard moves (the APG drag-and-drop advice). Space picks up, the arrows move,
// Space drops, Escape cancels, and each step is announced in `.lt-board-live`.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled, triggerEvent } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { BoardHarness } from '@ember-lattice/test-support'
import { LatticeBoard } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'
import type { TOC } from '@ember/component/template-only'
import {
  IssueBoard,
  IssueCard,
  STATUSES,
  issueId,
  makeIssues,
  statusLabel,
  statusOf,
} from 'test-app/board/fixtures'
import type { Issue } from 'test-app/board/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { until } from 'test-app/tests/helpers/until'

const board = () => BoardHarness.named(ember(), 'Issues')
const outside = () => createQuery(ember(), [], role('button', { name: 'Outside' }))

/** A board with text and a button before it, for a move out of the board. */
const Board: TOC<{ Args: { data: IssueBoard; cardLabel?: (issue: Issue) => string } }> = <template>
  <ListStyles />
  <BoardStyles />
  <p class="outside-text">Some text</p>
  <button type="button" class="outside-button">Outside</button>
  <LatticeBoard
    @items={{@data.issues}}
    @label="Issues"
    @getItemId={{issueId}}
    @lanes={{STATUSES}}
    @laneOf={{statusOf}}
    @laneLabel={{statusLabel}}
    @onMove={{@data.move}}
    @cardLabel={{@cardLabel}}
    @estimateSize={{40}}
    as |issue|
  >
    <IssueCard @issue={{issue}} />
  </LatticeBoard>
</template>

module('Board | keyboard', function (hooks) {
  setupRenderingTest(hooks)

  test('Space picks up, ArrowDown moves in the lane, Space drops and calls @onMove', async function (assert) {
    const data = new IssueBoard(makeIssues(3))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <LatticeBoard
          @items={{data.issues}}
          @label="Issues"
          @getItemId={{issueId}}
          @lanes={{STATUSES}}
          @laneOf={{statusOf}}
          @laneLabel={{statusLabel}}
          @onMove={{data.move}}
          @estimateSize={{40}}
          as |issue|
        >
          <IssueCard @issue={{issue}} />
        </LatticeBoard>
      </template>,
    )
    await board().keyboardMove('todo-0', [' '])
    await board().announcement().should.equal('Picked up To do 0. Use the arrow keys to move it.')
    await board().pickedUpCard().should.equal('todo-0')
    // Space does not select.
    await (await board().lane('todo')).selectedIds().should.eql([])

    await board().press('ArrowDown')
    // The card moves down.
    await board().cardsIn('todo').should.eql(['todo-1', 'todo-0', 'todo-2'])
    // The card keeps the focus.
    await board().focusedCard().should.equal('todo-0')
    await board().announcement().should.equal('To do 0: To do, position 2 of 3.')
    assert.deepEqual(data.calls, [], 'no call before the drop')

    await board().press(' ')
    assert.deepEqual(data.calls, [{ id: 'todo-0', toLane: 'todo', toIndex: 1, fromLane: 'todo' }])
    await board().cardsIn('todo').should.eql(['todo-1', 'todo-0', 'todo-2'])
    await board().pickedUpCard().should.be.null()
    await board().announcement().should.equal('Dropped To do 0 in To do, position 2 of 3.')
    await a11yAuditChecked()
  })

  test('ArrowRight and ArrowLeft move to the next and the previous lane; Escape cancels', async function (assert) {
    const data = new IssueBoard(makeIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <LatticeBoard
          @items={{data.issues}}
          @label="Issues"
          @getItemId={{issueId}}
          @lanes={{STATUSES}}
          @laneOf={{statusOf}}
          @laneLabel={{statusLabel}}
          @onMove={{data.move}}
          @estimateSize={{40}}
          as |issue|
        >
          <IssueCard @issue={{issue}} />
        </LatticeBoard>
      </template>,
    )
    await board().keyboardMove('todo-1', [' '])
    await board().press('ArrowRight')
    await until(async () => (await board().focusedCard()) === 'todo-1')
    await board().cardsIn('todo').should.eql(['todo-0'])
    // Same height in the lane.
    await board().cardsIn('doing').should.eql(['doing-0', 'todo-1', 'doing-1'])
    await board().laneTitle('doing').should.equal('Doing 3')
    await board().announcement().should.equal('To do 1: Doing, position 2 of 3.')
    await board().press('ArrowRight')
    await until(async () => (await board().focusedCard()) === 'todo-1')
    await board().cardsIn('done').should.include('todo-1')
    await board().press('ArrowRight')
    // No lane after the last.
    await board().cardsIn('done').should.include('todo-1')
    await board().press('ArrowLeft')
    await until(async () => (await board().focusedCard()) === 'todo-1')
    await board().cardsIn('doing').should.include('todo-1')

    await board().press('Escape')
    await until(async () => (await board().focusedCard()) === 'todo-1')
    // The card goes back.
    await board().cardsIn('todo').should.eql(['todo-0', 'todo-1'])
    await board().cardsIn('doing').should.eql(['doing-0', 'doing-1'])
    assert.deepEqual(data.calls, [], 'no call')
    await board()
      .announcement()
      .should.equal('Move canceled. To do 1 is back in To do, position 2 of 2.')
    await a11yAuditChecked()
  })

  test('in RTL, ArrowLeft moves to the next lane', async function () {
    const data = new IssueBoard(makeIssues(1))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <div dir="rtl">
          <LatticeBoard
            @items={{data.issues}}
            @label="Issues"
            @getItemId={{issueId}}
            @lanes={{STATUSES}}
            @laneOf={{statusOf}}
            @laneLabel={{statusLabel}}
            @onMove={{data.move}}
            @estimateSize={{40}}
            as |issue|
          >
            <IssueCard @issue={{issue}} />
          </LatticeBoard>
        </div>
      </template>,
    )
    await board().keyboardMove('todo-0', [' '])
    await board().press('ArrowLeft')
    await until(async () => (await board().focusedCard()) === 'todo-0')
    // ArrowLeft goes to the next lane.
    await board().cardsIn('doing').should.include('todo-0')
    await board().press('ArrowRight')
    await until(async () => (await board().focusedCard()) === 'todo-0')
    // ArrowRight goes back.
    await board().cardsIn('todo').should.include('todo-0')
    await board().press('Escape')
    await a11yAuditChecked()
  })

  test('a move to a scrolled lane puts the card in the view of that lane', async function (assert) {
    const data = new IssueBoard([...makeIssues(1, ['todo']), ...makeIssues(200, ['doing'])])
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <LatticeBoard
          @items={{data.issues}}
          @label="Issues"
          @getItemId={{issueId}}
          @lanes={{STATUSES}}
          @laneOf={{statusOf}}
          @laneLabel={{statusLabel}}
          @onMove={{data.move}}
          @estimateSize={{40}}
          as |issue|
        >
          <IssueCard @issue={{issue}} />
        </LatticeBoard>
      </template>,
    )
    await (await board().lane('doing')).scrollToItem('doing-100')
    await board().keyboardMove('todo-0', [' '])
    await board().press('ArrowRight')
    await until(async () => (await board().focusedCard()) === 'todo-0')
    const index = await board().cardIndex('todo-0')
    assert.true(index >= 90 && index <= 110, `the card is near the view (index ${index})`)
    await board().press(' ')
    assert.deepEqual(data.calls, [
      { id: 'todo-0', toLane: 'doing', toIndex: index, fromLane: 'todo' },
    ])
    await a11yAuditChecked()
  })

  test('a focus move out of the board (Tab) cancels a keyboard move', async function (assert) {
    const data = new IssueBoard(makeIssues(2))
    await render(<template><Board @data={{data}} /></template>)
    await board().keyboardMove('todo-0', [' '])
    await board().press('ArrowRight')
    await until(async () => (await board().focusedCard()) === 'todo-0')
    await outside().focus()
    // The card goes back.
    await board().cardsIn('todo').should.eql(['todo-0', 'todo-1'])
    await board().pickedUpCard().should.be.null()
    await board()
      .announcement()
      .should.equal('Move canceled. To do 0 is back in To do, position 1 of 2.')
    // The card does not take the focus back.
    assert.strictEqual(document.activeElement?.textContent, 'Outside')
    assert.deepEqual(data.calls, [], 'no call')
    await a11yAuditChecked()
  })

  test('a click out of the board cancels a keyboard move', async function (assert) {
    const data = new IssueBoard(makeIssues(2))
    await render(<template><Board @data={{data}} /></template>)
    await board().keyboardMove('todo-0', [' '])
    await board().press('ArrowDown')
    await outside().click()
    // The card goes back.
    await board().cardsIn('todo').should.eql(['todo-0', 'todo-1'])
    await board()
      .announcement()
      .should.equal('Move canceled. To do 0 is back in To do, position 1 of 2.')

    // A press on text that cannot have the focus. (`click` sends no `pointerdown`.)
    await board().keyboardMove('todo-0', [' '])
    await board().press('ArrowDown')
    await triggerEvent('.outside-text', 'pointerdown', { pointerId: 1, button: 0 })
    // The card goes back after a click on text.
    await board().cardsIn('todo').should.eql(['todo-0', 'todo-1'])
    await board()
      .announcement()
      .should.equal('Move canceled. To do 0 is back in To do, position 1 of 2.')
    assert.deepEqual(data.calls, [], 'no call')
    await a11yAuditChecked()
  })

  test('a move cancels when the lane renders again without the card', async function () {
    const data = new IssueBoard(makeIssues(2))
    await render(<template><Board @data={{data}} /></template>)
    await board().keyboardMove('todo-0', [' '])
    data.issues = data.issues.filter(issue => issue.id !== 'todo-0')
    await settled()
    await board().cardsIn('todo').should.eql(['todo-1'])
    await board().announcement().should.equal('Move canceled. To do 0 is not on the board.')
    // The board does not keep the old card: Space on another card picks it up.
    await board().keyboardMove('todo-1', [' '])
    await board().announcement().should.equal('Picked up To do 1. Use the arrow keys to move it.')
    await board().press('Escape')
    await a11yAuditChecked()
  })

  test('a move in the board, and a move to another lane, do not cancel', async function (assert) {
    const data = new IssueBoard(makeIssues(2))
    await render(<template><Board @data={{data}} /></template>)
    await board().keyboardMove('todo-0', [' '])
    await board().press('ArrowRight')
    await settled()
    await until(async () => (await board().focusedCard()) === 'todo-0')
    await board().press('ArrowDown')
    await settled()
    await board().pickedUpCard().should.equal('todo-0')
    await board().press(' ')
    assert.deepEqual(data.calls, [{ id: 'todo-0', toLane: 'doing', toIndex: 1, fromLane: 'todo' }])
    await a11yAuditChecked()
  })

  test('@cardLabel gives the card name in the announcements', async function () {
    const data = new IssueBoard(makeIssues(1))
    const cardLabel = (issue: Issue) => `Issue ${issue.id}`
    await render(<template><Board @data={{data}} @cardLabel={{cardLabel}} /></template>)
    await board().keyboardMove('todo-0', [' '])
    await board()
      .announcement()
      .should.equal('Picked up Issue todo-0. Use the arrow keys to move it.')
    await board().press('ArrowRight')
    await board().announcement().should.equal('Issue todo-0: Doing, position 1 of 2.')
    await board().press('Escape')
    await board()
      .announcement()
      .should.equal('Move canceled. Issue todo-0 is back in To do, position 1 of 1.')
    await a11yAuditChecked()
  })
})
