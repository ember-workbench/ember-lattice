// LatticeBoard in the template form (ADR 0028, FR-10): `<b.Lane>` declares a lane and `<b.Card>`
// gives the content of each card. The board makes the same DOM as with `@lanes` and
// `@laneLabel`, and no render writes tracked state that it has read.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { tracked } from '@glimmer/tracking'
import { render, resetOnerror, settled, setupOnerror } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { LatticeBoard } from '@ember-lattice/ember'
import { BoardHarness, ListHarness } from '@ember-lattice/test-support'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'
import {
  DeclaredIssueBoard,
  EngineIssueBoard,
  IssueBoard,
  IssueCard,
  makeIssues,
  statusOf,
} from 'test-app/board/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

install(QUnit)

/** Collects the backtracking errors of the development build. */
function watchErrors() {
  const errors: string[] = []
  const onError = (event: ErrorEvent) => errors.push(event.message)
  window.addEventListener('error', onError)
  return { errors, stop: () => window.removeEventListener('error', onError) }
}

module('Board | template form', function (hooks) {
  setupRenderingTest(hooks)

  hooks.afterEach(() => resetOnerror())

  test('the declarations make the same DOM as @lanes and @laneLabel', async function () {
    const engine = new IssueBoard(makeIssues(2))
    const declared = new IssueBoard(makeIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <div class="engine"><EngineIssueBoard @data={{engine}} @label="Engine" /></div>
        <div class="declared"><DeclaredIssueBoard @data={{declared}} @label="Declared" /></div>
      </template>,
    )
    const declaredBoard = BoardHarness.named(ember(), 'Declared')
    // The declarations render no element.
    await declaredBoard.isFirstInParent().should.be.true()
    await declaredBoard.lanes().should.have.lengthOf(3)
    await declaredBoard.markup().should.equal(await BoardHarness.named(ember(), 'Engine').markup())
    await a11yAuditChecked()
  })

  test('a keyboard move to Done: the live region and the lanes use the @label of each lane', async function (assert) {
    const data = new IssueBoard(makeIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <DeclaredIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const board = BoardHarness.named(ember(), 'Issues')
    await board.lanes().should.eql(['todo', 'doing', 'done'])
    for (const label of ['To do', 'Doing', 'Done']) {
      await assert.harness(ListHarness.named(ember(), label, 'listbox')).isPresent()
    }
    await board.laneTitle('done').should.equal('Done 2')

    await board.keyboardMove('todo-0', [' ', 'ArrowRight', 'ArrowRight', ' '])
    assert.deepEqual(data.calls.at(-1), {
      id: 'todo-0',
      toLane: 'done',
      toIndex: 0,
      fromLane: 'todo',
    })
    await board.announcement().should.equal('Dropped To do 0 in Done, position 1 of 3.')
    await board.cardsIn('done').should.eql(['todo-0', 'done-0', 'done-1'])
    await a11yAuditChecked()
  })

  test('a <:header> block replaces the label and the count in the lane title', async function (assert) {
    const data = new IssueBoard(makeIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <LatticeBoard
          @items={{data.issues}}
          @label="Issues"
          @laneOf={{statusOf}}
          @onMove={{data.move}}
          @estimateSize={{40}}
          as |b|
        >
          <b.Lane @key="todo" @label="To do" />
          <b.Lane @key="done" @label="Done">
            <:header as |lane|>
              <span class="custom-title">{{lane.label}} ({{lane.count}}, {{lane.key}})</span>
            </:header>
          </b.Lane>
          <b.Card as |issue|><IssueCard @issue={{issue}} /></b.Card>
        </LatticeBoard>
      </template>,
    )
    const board = BoardHarness.named(ember(), 'Issues')
    await board.laneTitle('done').should.equal('Done (2, done)')
    // A lane with no block.
    await board.laneTitle('todo').should.equal('To do 2')
    // The title stays a heading and labels the lane.
    await board.laneHeading('done').should.eql({ role: 'heading', labelsLane: true })
    // The title text is the block only, with no count; the To do title above has no block.
    await assert.harness(ListHarness.named(ember(), 'Done', 'listbox')).isPresent()

    await board.keyboardMove('todo-0', [' ', 'ArrowRight', ' '])
    await board.laneTitle('done').should.equal('Done (3, done)')
    assert.true((await board.announcement()).startsWith('Dropped To do 0 in Done'))
    await a11yAuditChecked()
  })

  test('a lane in an {{#if}} takes its template place, with no backtracking error', async function (assert) {
    class Model {
      @tracked showDoing = false
    }
    const model = new Model()
    const data = new IssueBoard(makeIssues(1))
    const watch = watchErrors()
    try {
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <LatticeBoard
            @items={{data.issues}}
            @label="Issues"
            @laneOf={{statusOf}}
            @estimateSize={{40}}
            as |b|
          >
            <b.Lane @key="todo" @label="To do" />
            {{#if model.showDoing}}
              <b.Lane @key="doing" @label="Doing" />
            {{/if}}
            <b.Lane @key="done" @label="Done" />
            <b.Card as |issue|><IssueCard @issue={{issue}} /></b.Card>
          </LatticeBoard>
        </template>,
      )
      const board = BoardHarness.named(ember(), 'Issues')
      await board.lanes().should.eql(['todo', 'done'])
      model.showDoing = true
      await settled()
      // The template order.
      await board.lanes().should.eql(['todo', 'doing', 'done'])
      await board.cardsIn('doing').should.eql(['doing-0'])
      model.showDoing = false
      await settled()
      // A removed declaration removes its lane.
      await board.lanes().should.eql(['todo', 'done'])
    } finally {
      watch.stop()
    }
    assert.deepEqual(watch.errors, [], 'no backtracking error')
    await a11yAuditChecked()
  })

  test('the drag preview shows the <b.Card> block of the dragged item', async function () {
    const data = new IssueBoard(makeIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <DeclaredIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const board = BoardHarness.named(ember(), 'Issues')
    await board.startDrag('todo-1')
    await board.dragPreview().should.equal('To do 1')
    await board.endDrag()
    await board.dragPreview().should.be.null()
    await a11yAuditChecked()
  })

  test('two lanes with one key fail with a clear message', async function (assert) {
    assert.expect(1)
    const data = new IssueBoard(makeIssues(1))
    setupOnerror(error => {
      assert.true(
        String((error as Error).message).includes('two lanes have the key "todo"'),
        'the message names the key',
      )
    })
    await render(
      <template>
        <LatticeBoard @items={{data.issues}} @label="Issues" @laneOf={{statusOf}} as |b|>
          <b.Lane @key="todo" @label="To do" />
          <b.Lane @key="todo" @label="Again" />
        </LatticeBoard>
      </template>,
    )
  })
})
