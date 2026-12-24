// LatticeBoard: a move is an edit. The card shows its new place while the @onMove promise is
// in progress. If the promise rejects, the card goes back and the board announces the failure.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { BoardHarness } from '@ember-lattice/test-support'
import { tracked } from '@glimmer/tracking'
import { LatticeBoard } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'
import {
  IssueCard,
  STATUSES,
  issueId,
  makeIssues,
  statusLabel,
  statusOf,
} from 'test-app/board/fixtures'
import type { Issue, Status } from 'test-app/board/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const board = () => BoardHarness.named(ember(), 'Issues')

/** A move that the test resolves or rejects. It does not change the items. */
class Deferred {
  @tracked issues: Issue[] = makeIssues(2)
  resolve: () => void = () => {}
  reject: (error: Error) => void = () => {}
  move = (_issue: Issue, _to: Status, _index: number, _from: Status) =>
    new Promise<void>((resolve, reject) => {
      this.resolve = resolve
      this.reject = reject
    })
}

module('Board | move', function (hooks) {
  setupRenderingTest(hooks)

  test('the card shows its new place while the move is in progress', async function (assert) {
    const data = new Deferred()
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
    await board().press('ArrowRight')
    await board().press(' ')
    // Optimistic: in the new lane.
    await board().cardsIn('doing').should.include('todo-0')
    await board().cardsIn('todo').should.eql(['todo-1'])
    await board().laneTitle('doing').should.equal('Doing 3')

    // The app changes the data, then the promise resolves.
    data.issues = data.issues.map(i => (i.id === 'todo-0' ? { ...i, status: 'doing' } : i))
    data.resolve()
    await settled()
    assert.strictEqual(
      (await board().cardsIn('doing')).filter(id => id === 'todo-0').length,
      1,
      'no copy',
    )
    await board().cardsIn('todo').should.eql(['todo-1'])
    await a11yAuditChecked()
  })

  test('a rejected move puts the card back and announces the failure', async function () {
    const data = new Deferred()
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
    await board().press('ArrowRight')
    await board().press(' ')
    await board().cardsIn('doing').should.include('todo-0')
    data.reject(new Error('no'))
    await settled()
    // The card goes back.
    await board().cardsIn('todo').should.eql(['todo-0', 'todo-1'])
    await board().cardsIn('doing').should.not.include('todo-0')
    await board().announcement().should.equal('Could not move To do 0. It is back in To do.')
    await a11yAuditChecked()
  })

  test('an @onMove that throws puts the card back, announces the failure and throws', async function (assert) {
    const issues = makeIssues(2)
    const move = () => {
      throw new Error('no')
    }
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <LatticeBoard
          @items={{issues}}
          @label="Issues"
          @getItemId={{issueId}}
          @lanes={{STATUSES}}
          @laneOf={{statusOf}}
          @laneLabel={{statusLabel}}
          @onMove={{move}}
          @estimateSize={{40}}
          as |issue|
        >
          <IssueCard @issue={{issue}} />
        </LatticeBoard>
      </template>,
    )
    await board().keyboardMove('todo-0', [' '])
    await board().press('ArrowRight')
    // The error of a DOM event handler goes to window.onerror; catch it there for this press.
    let thrown: unknown = null
    const original = window.onerror
    window.onerror = (_message, _file, _line, _column, error) => {
      thrown = error
      return true
    }
    try {
      await board().press(' ')
      await settled()
    } finally {
      window.onerror = original
    }
    assert.true(thrown instanceof Error, 'the error is not silenced')
    // The card goes back.
    await board().cardsIn('todo').should.eql(['todo-0', 'todo-1'])
    await board().announcement().should.equal('Could not move To do 0. It is back in To do.')
    await a11yAuditChecked()
  })
})
