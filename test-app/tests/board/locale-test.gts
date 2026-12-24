// LatticeBoard: the locale text (ADR 0024). The owner settings and the `@localeText` arg replace
// the announcements of a keyboard move. Each message is one whole sentence with its params.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { BoardHarness } from '@ember-lattice/test-support'
import { setLatticeLocale } from '@ember-lattice/core'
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

const board = () => BoardHarness.named(ember(), 'Issues')
const press = (key: string) => board().keyboardMove('todo-0', [key])

module('Board | locale', function (hooks) {
  setupRenderingTest(hooks)

  test('the owner text replaces the announcements, with numbers in the locale', async function () {
    setLatticeLocale(this.owner, {
      locale: 'ar-EG',
      text: {
        'board.pickedUp': 'Aufgenommen: {card}.',
        'board.moved': '{card}: {lane}, Platz {position} von {total}.',
      },
    })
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
    await press(' ')
    await board().announcement.should.equal('Aufgenommen: To do 0.')
    await press('ArrowDown')
    // The numbers are in the locale.
    await board().announcement.should.equal('To do 0: To do, Platz ٢ von ٣.')
    await press('Escape')
    await a11yAuditChecked()
  })

  test('the @localeText arg replaces the owner text', async function () {
    setLatticeLocale(this.owner, { text: { 'board.pickedUp': 'Owner: {card}.' } })
    const data = new IssueBoard(makeIssues(2))
    const text = { 'board.pickedUp': 'Local: {card}.', 'board.moveCanceled': 'Back: {card}.' }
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
          @localeText={{text}}
          as |issue|
        >
          <IssueCard @issue={{issue}} />
        </LatticeBoard>
      </template>,
    )
    await press(' ')
    await board().announcement.should.equal('Local: To do 0.')
    await press('Escape')
    await board().announcement.should.equal('Back: To do 0.')
    await a11yAuditChecked()
  })
})
