// LatticeBoard: pointer drag. A press becomes a drag after 4 px. A line shows the drop place.
// The drop calls @onMove. Escape cancels. A lane scrolls when the pointer is near its edge.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import {
  click,
  find,
  findAll,
  render,
  settled,
  triggerEvent,
  triggerKeyEvent,
  waitUntil,
} from '@ember/test-helpers'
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

const card = (id: string) => `.lt-list-item[data-item-id="${id}"]`
const lane = (key: string) => `.lt-board-lane[data-lane="${key}"]`
const laneIds = (key: string) =>
  findAll(`${lane(key)} .lt-list-item`)
    .sort((a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index')))
    .map(item => item.getAttribute('data-item-id'))

const center = (selector: string) => {
  const box = find(selector)!.getBoundingClientRect()
  return { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }
}
const down = (selector: string) =>
  triggerEvent(selector, 'pointerdown', { pointerId: 1, button: 0, ...center(selector) })
const move = (at: { clientX: number; clientY: number }) =>
  triggerEvent(document, 'pointermove', { pointerId: 1, ...at })
const up = (at: { clientX: number; clientY: number }) =>
  triggerEvent(document, 'pointerup', { pointerId: 1, ...at })

/** A point in the upper half of a card: the drop goes before it. */
const above = (selector: string) => {
  const box = find(selector)!.getBoundingClientRect()
  return { clientX: box.left + box.width / 2, clientY: box.top + 2 }
}

module('Board | pointer', function (hooks) {
  setupRenderingTest(hooks)

  test('a drag of 4 px or more starts; a line shows the drop place; the drop calls @onMove', async function (assert) {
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
    const start = center(card('todo-0'))
    await down(card('todo-0'))
    await move({ clientX: start.clientX + 3, clientY: start.clientY })
    assert.dom('.lt-board-drag-preview').doesNotExist('3 px is not a drag')
    await move({ clientX: start.clientX + 4, clientY: start.clientY })
    assert.dom('.lt-board-drag-preview').exists('4 px starts a drag')
    assert.dom('.lt-board-drag-preview').hasAria('hidden', 'true').hasText('To do 0')

    const target = above(card('doing-1'))
    await move(target)
    assert.dom(`${lane('doing')} .lt-board-drop-line`).exists('a line in the target lane')
    assert.dom(`${lane('todo')} .lt-board-drop-line`).doesNotExist()
    const line = find(`${lane('doing')} .lt-board-drop-line`)!.getBoundingClientRect()
    const before = find(card('doing-1'))!.getBoundingClientRect()
    assert.true(Math.abs(line.top - before.top) <= 2, 'the line is at the top of doing-1')

    await up(target)
    // The browser sends a click after the press; it must not select the card.
    await click(card('todo-0'))
    assert.deepEqual(data.calls, [{ id: 'todo-0', toLane: 'doing', toIndex: 1, fromLane: 'todo' }])
    assert.deepEqual(laneIds('doing'), ['doing-0', 'todo-0', 'doing-1', 'doing-2'])
    assert.dom('.lt-board-drag-preview').doesNotExist()
    assert.dom('.lt-board-drop-line').doesNotExist()
    assert.dom(card('todo-0')).hasAria('selected', 'false', 'the click after a drag does nothing')
    assert.strictEqual(
      find('.lt-board-live')!.textContent!.trim(),
      'Dropped To do 0 in Doing, position 2 of 4.',
    )
    await a11yAuditChecked()
  })

  test('a drop in the same lane, and in an empty lane', async function (assert) {
    const data = new IssueBoard(makeIssues(3, ['todo']))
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
    // Down by one: before todo-2 is index 1 after the card leaves index 0.
    await down(card('todo-0'))
    const target = above(card('todo-2'))
    await move({ ...target, clientY: target.clientY - 10 })
    await move(target)
    await up(target)
    assert.deepEqual(data.calls.at(-1), {
      id: 'todo-0',
      toLane: 'todo',
      toIndex: 1,
      fromLane: 'todo',
    })
    assert.deepEqual(laneIds('todo'), ['todo-1', 'todo-0', 'todo-2'])

    await down(card('todo-2'))
    const empty = center(`${lane('done')} .lt-list-scroller`)
    await move({ ...empty, clientX: empty.clientX - 10 })
    await move(empty)
    assert.dom(`${lane('done')} .lt-board-drop-line`).exists('a line in the empty lane')
    await up(empty)
    assert.deepEqual(data.calls.at(-1), {
      id: 'todo-2',
      toLane: 'done',
      toIndex: 0,
      fromLane: 'todo',
    })
    assert.deepEqual(laneIds('done'), ['todo-2'])
    await a11yAuditChecked()
  })

  test('Escape cancels a drag', async function (assert) {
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
    await down(card('todo-0'))
    const target = above(card('doing-0'))
    await move(target)
    assert.dom('.lt-board-drag-preview').exists()
    await triggerKeyEvent(document, 'keydown', 'Escape')
    assert.dom('.lt-board-drag-preview').doesNotExist('Escape ends the drag')
    assert.dom('.lt-board-drop-line').doesNotExist()
    await up(target)
    assert.deepEqual(data.calls, [], 'no move')
    assert.deepEqual(laneIds('todo'), ['todo-0', 'todo-1'])
    await a11yAuditChecked()
  })

  test('a lane scrolls when the pointer is near its bottom edge', async function (assert) {
    const data = new IssueBoard([...makeIssues(1, ['todo']), ...makeIssues(100, ['doing'])])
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
    const scroller = find(`${lane('doing')} .lt-list-scroller`)!
    const box = scroller.getBoundingClientRect()
    await down(card('todo-0'))
    await move({ clientX: box.left + box.width / 2, clientY: box.bottom - 4 })
    await waitUntil(() => scroller.scrollTop > 40, { timeout: 2000 })
    assert.true(scroller.scrollTop > 40, 'the lane scrolls down')
    await triggerKeyEvent(document, 'keydown', 'Escape')
    const top = scroller.scrollTop
    await new Promise(resolve => setTimeout(resolve, 100))
    assert.strictEqual(scroller.scrollTop, top, 'the scroll stops with the drag')
    await up({ clientX: 0, clientY: 0 })
    await a11yAuditChecked()
  })

  test('a touch drag: the cards have touch-action none, and a touch drag moves a card', async function (assert) {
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
    const touchAction = (selector: string) => getComputedStyle(find(selector)!).touchAction
    assert.strictEqual(
      touchAction(`${card('todo-0')} .lt-board-card`),
      'none',
      'a touch pan on a card starts a drag, not a scroll',
    )
    assert.strictEqual(touchAction('.lt-board'), 'auto', 'the page scrolls outside the cards')
    assert.strictEqual(touchAction(`${lane('todo')} .lt-list-scroller`), 'auto')

    const touch = { pointerId: 2, pointerType: 'touch', button: 0 }
    const start = center(card('todo-0'))
    await triggerEvent(card('todo-0'), 'pointerdown', { ...touch, ...start })
    await triggerEvent(document, 'pointermove', { ...touch, ...start, clientY: start.clientY + 5 })
    assert.dom('.lt-board-drag-preview').exists('a touch move starts a drag')
    const target = above(card('doing-1'))
    await triggerEvent(document, 'pointermove', { ...touch, ...target })
    await triggerEvent(document, 'pointerup', { ...touch, ...target })
    assert.deepEqual(data.calls, [{ id: 'todo-0', toLane: 'doing', toIndex: 1, fromLane: 'todo' }])
    await a11yAuditChecked()
  })

  test('a card that leaves @items during a drag does not move, and a message says so', async function (assert) {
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
    const start = center(card('todo-0'))
    await down(card('todo-0'))
    await move({ clientX: start.clientX + 10, clientY: start.clientY })
    data.issues = data.issues.filter(issue => issue.id !== 'todo-0')
    await settled()
    const target = above(card('doing-1'))
    await move(target)
    await up(target)
    assert.deepEqual(data.calls, [], 'no move of a card that is gone')
    assert.dom('.lt-board-drag-preview').doesNotExist()
    assert.dom('.lt-board-live').hasText('Move canceled. To do 0 is not on the board.')
    await a11yAuditChecked()
  })

  test('a drop gives @onMove the item of @items now', async function (assert) {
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
    const start = center(card('todo-0'))
    await down(card('todo-0'))
    await move({ clientX: start.clientX + 10, clientY: start.clientY })
    // Another user changes the title during the drag.
    data.issues = data.issues.map(issue =>
      issue.id === 'todo-0' ? { ...issue, title: 'New title' } : issue,
    )
    await settled()
    const target = above(card('doing-1'))
    await move(target)
    await up(target)
    assert.strictEqual(data.issues.find(issue => issue.id === 'todo-0')?.title, 'New title')
    await a11yAuditChecked()
  })
})
