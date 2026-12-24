// LatticeBoard: the DOM of docs/prd/2026-12-01-m3-list-board-contract/index.html, section 2.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { BoardHarness } from '@ember-lattice/test-support'
import { LatticeBoard } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'
import {
  IssueBoard,
  IssueCard,
  STATUSES,
  issueId,
  makeIssues,
  statusLabel,
  statusOf,
} from 'test-app/board/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

module('Board | render', function (hooks) {
  setupRenderingTest(hooks)

  test('lanes are labelled groups that hold a listbox, with a title and a count', async function () {
    const data = new IssueBoard([...makeIssues(3, ['todo']), ...makeIssues(1, ['done'])])
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <LatticeBoard
          @items={{data.issues}}
          @label="Issues by status"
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
    // The board is a region with the name of @label.
    const region = [role('region', { name: 'Issues by status' })]
    const board = BoardHarness.named(ember(), 'Issues by status')
    await board.should.not.be.absent()
    // One lane for each key, in order.
    await board.lanes().should.eql(['todo', 'doing', 'done'])
    for (const key of await board.lanes()) {
      // Each lane is a group, labelled by its title, and the title is a heading at level 3.
      const title = await board.laneTitle(key)
      await createQuery(ember(), region, role('group', { name: title })).should.not.be.absent()
      await createQuery(
        ember(),
        region,
        role('heading', { name: title, level: 3 }),
      ).should.not.be.absent()
    }
    await board.laneTitle('todo').should.equal('To do 3')
    await board.laneTitle('doing').should.equal('Doing 0')
    const todo = await board.lane('todo')
    await todo.should.not.be.absent()
    await board.cardsIn('todo').should.eql(['todo-0', 'todo-1', 'todo-2'])
    await (await board.lane('done')).item('done-0').should.readAs('Done 0')
    await board.announcement.should.equal('')
    await board.liveRegion().should.eql({ live: 'assertive', hidden: true })
    // No preview without a drag.
    await board.isDragging.should.be.false()
    await a11yAuditChecked()
  })

  test('@headingLevel sets the level of the lane titles, so the board can sit under an h1', async function () {
    const data = new IssueBoard(makeIssues(2, ['todo']))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <h1>Issues</h1>
        <LatticeBoard
          @items={{data.issues}}
          @label="Issues by status"
          @getItemId={{issueId}}
          @lanes={{STATUSES}}
          @laneOf={{statusOf}}
          @laneLabel={{statusLabel}}
          @estimateSize={{40}}
          @headingLevel={{2}}
          as |issue|
        >
          <IssueCard @issue={{issue}} />
        </LatticeBoard>
      </template>,
    )
    const region = [role('region', { name: 'Issues by status' })]
    const board = BoardHarness.named(ember(), 'Issues by status')
    for (const key of await board.lanes()) {
      const title = await board.laneTitle(key)
      await createQuery(
        ember(),
        region,
        role('heading', { name: title, level: 2 }),
      ).should.not.be.absent()
    }
    await a11yAuditChecked()
  })
})
