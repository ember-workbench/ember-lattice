// LatticeBoard with `@swimlanes`: a second dimension of lanes. Each swimlane is a row (a group
// with a heading), and each lane of a row is a listbox. A card moves between the lanes and
// between the swimlanes, by pointer and by keyboard.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, findAll, focus, render, triggerKeyEvent, waitUntil } from '@ember/test-helpers'
import { LatticeBoard } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'
import {
  IssueBoard,
  OWNERS,
  STATUSES,
  SwimlaneIssueBoard,
  issueId,
  makeOwnedIssues,
  ownerLabel,
  ownerOf,
  statusLabel,
  statusOf,
} from 'test-app/board/fixtures'
import type { Issue, Owner } from 'test-app/board/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const card = (id: string) => `.lt-list-item[data-item-id="${id}"]`
const cell = (swimlane: string, lane: string) =>
  `.lt-board-swimlane[data-swimlane="${swimlane}"] .lt-board-lane[data-lane="${lane}"]`
const cellIds = (swimlane: string, lane: string) =>
  findAll(`${cell(swimlane, lane)} .lt-list-item`)
    .sort((a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index')))
    .map(item => item.getAttribute('data-item-id'))
const live = () => find('.lt-board-live')!.textContent!.trim()
const press = (key: string) => triggerKeyEvent(document.activeElement!, 'keydown', key)
const focusedId = () => document.activeElement?.getAttribute('data-item-id')

module('Board | swimlanes', function (hooks) {
  setupRenderingTest(hooks)

  test('each swimlane is a group with a heading; each cell is a listbox with a unique name', async function (assert) {
    const data = new IssueBoard(makeOwnedIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <SwimlaneIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    assert.dom('.lt-board').hasAttribute('data-swimlanes')
    const rows = findAll('.lt-board > .lt-board-swimlane')
    assert.deepEqual(
      rows.map(row => row.getAttribute('data-swimlane')),
      ['ann', 'bob'],
    )
    assert.dom(rows[0]).hasAttribute('role', 'group')
    const title = rows[0]!.querySelector('.lt-board-swimlane-title')!
    assert.dom(rows[0]).hasAria('labelledby', title.id)
    assert.dom(title).hasAttribute('role', 'heading')
    assert.dom(title).hasAria('level', '3')
    assert.dom(title).hasText(/Ann\s*6/, 'the swimlane title has its card count')
    assert.dom(`${cell('ann', 'todo')} .lt-board-lane-title`).hasAria('level', '4')
    assert.dom(`${cell('bob', 'doing')} .lt-list`).hasAria('label', 'Doing, Bob')
    assert.deepEqual(cellIds('ann', 'todo'), ['ann-todo-0', 'ann-todo-1'])
    assert.deepEqual(cellIds('bob', 'done'), ['bob-done-0', 'bob-done-1'])
    await a11yAuditChecked()
  })

  test('a board with no @swimlanes renders no swimlane row', async function (assert) {
    const data = new IssueBoard(makeOwnedIssues(1))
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
          as |issue|
        >
          {{issue.title}}
        </LatticeBoard>
      </template>,
    )
    assert.dom('.lt-board').doesNotHaveAttribute('data-swimlanes')
    assert.dom('.lt-board-swimlane').doesNotExist()
    assert.strictEqual(findAll('.lt-board > .lt-board-lane').length, 3)
    await a11yAuditChecked()
  })

  test('an item with a swimlane key that is not in @swimlanes is not shown', async function (assert) {
    const issues = makeOwnedIssues(1)
    const lanes: Owner[] = ['bob']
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
          @swimlanes={{lanes}}
          @swimlaneOf={{ownerOf}}
          @swimlaneLabel={{ownerLabel}}
          @estimateSize={{40}}
          as |issue|
        >
          {{issue.title}}
        </LatticeBoard>
      </template>,
    )
    assert.strictEqual(findAll('.lt-board > .lt-board-swimlane').length, 1)
    assert.dom('[data-item-id^="ann-"]').doesNotExist('the Ann issues are not on the board')
    assert.deepEqual(cellIds('bob', 'todo'), ['bob-todo-0'])
    await a11yAuditChecked()
  })

  test('ArrowDown at the end of a cell moves to the next swimlane; ArrowUp goes back', async function (assert) {
    const data = new IssueBoard(makeOwnedIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <SwimlaneIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    await focus(card('ann-todo-1'))
    await press(' ')
    await press('ArrowDown')
    await waitUntil(() => focusedId() === 'ann-todo-1')
    assert.deepEqual(cellIds('ann', 'todo'), ['ann-todo-0'])
    assert.deepEqual(cellIds('bob', 'todo'), ['ann-todo-1', 'bob-todo-0', 'bob-todo-1'])
    assert.strictEqual(live(), 'Ann To do 1: To do, Bob, position 1 of 3.')
    await press('ArrowDown')
    await waitUntil(() => focusedId() === 'ann-todo-1')
    assert.deepEqual(cellIds('bob', 'todo'), ['bob-todo-0', 'ann-todo-1', 'bob-todo-1'])
    await press('ArrowUp')
    await press('ArrowUp')
    await waitUntil(() => focusedId() === 'ann-todo-1')
    assert.deepEqual(cellIds('ann', 'todo'), ['ann-todo-0', 'ann-todo-1'], 'back at the end')
    await press('ArrowUp')
    await press('ArrowUp')
    await press('ArrowUp')
    await waitUntil(() => focusedId() === 'ann-todo-1')
    assert.deepEqual(cellIds('ann', 'todo'), ['ann-todo-1', 'ann-todo-0'], 'no swimlane before')

    await press('ArrowDown')
    await press('ArrowDown')
    await press('ArrowRight')
    await waitUntil(() => focusedId() === 'ann-todo-1')
    assert.true(cellIds('bob', 'doing').includes('ann-todo-1'), 'ArrowRight stays in the swimlane')
    await press(' ')
    const call = data.calls.at(-1)
    assert.strictEqual(call?.toLane, 'doing')
    assert.strictEqual(call?.toSwimlane, 'bob')
    assert.strictEqual(call?.fromSwimlane, 'ann')
    assert.strictEqual(call?.fromLane, 'todo')
    assert.strictEqual(data.issues.find(i => i.id === 'ann-todo-1')?.owner, 'bob')
    assert.true(live().startsWith('Dropped Ann To do 1 in Doing, Bob'))
    await a11yAuditChecked()
  })

  test('a drop in the same lane of another swimlane calls @onMove', async function (assert) {
    const calls: unknown[][] = []
    const issues = makeOwnedIssues(1)
    const move = (...args: [Issue, string, number, string, Owner?, Owner?]) => {
      calls.push([args[0].id, ...args.slice(1)])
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
          @swimlanes={{OWNERS}}
          @swimlaneOf={{ownerOf}}
          @swimlaneLabel={{ownerLabel}}
          @onMove={{move}}
          @estimateSize={{40}}
          as |issue|
        >
          {{issue.title}}
        </LatticeBoard>
      </template>,
    )
    await focus(card('ann-todo-0'))
    await press(' ')
    await press('ArrowDown')
    await press(' ')
    assert.deepEqual(calls, [['ann-todo-0', 'todo', 0, 'todo', 'bob', 'ann']])
    await a11yAuditChecked()
  })
})
