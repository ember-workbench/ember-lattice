// LatticeBoard with `@dropPlace='gap'` (ADR 0036): during a pointer drag the source card leaves
// the flow of its lane, and the cards move to open a gap of the height of the dragged card at
// the drop place. A slot is at the gap, and no drop line shows. The default is the drop line.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, findAll, render, settled, triggerEvent, waitUntil } from '@ember/test-helpers'
import { LatticeBoard, LatticeList } from '@ember-lattice/ember'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'
import {
  EngineIssueBoard,
  GapIssueBoard,
  GapSwimlaneIssueBoard,
  IssueBoard,
  makeIssues,
  makeOwnedIssues,
  issueId,
  STATUSES,
  statusLabel,
  statusOf,
} from 'test-app/board/fixtures'
import type { Issue } from 'test-app/board/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const card = (id: string) => `.lt-list-item[data-item-id="${id}"]`
const wrap = (id: string) => `${card(id)} .lt-board-card`
const lane = (key: string) => `.lt-board-lane[data-lane="${key}"]`
const cell = (swimlane: string, key: string) =>
  `.lt-board-swimlane[data-swimlane="${swimlane}"] .lt-board-lane[data-lane="${key}"]`
const laneIds = (key: string) =>
  findAll(`${lane(key)} .lt-list-item`)
    .sort((a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index')))
    .map(item => item.getAttribute('data-item-id'))

/** The HTML element of a selector. */
function el(selector: string): HTMLElement {
  const found = find(selector)
  if (!(found instanceof HTMLElement)) throw new Error(`no HTML element for ${selector}`)
  return found
}

const box = (selector: string) => find(selector)!.getBoundingClientRect()
const center = (selector: string) => {
  const r = box(selector)
  return { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }
}
/** A point in the upper half of a card: the drop goes before it. */
const above = (selector: string) => {
  const r = box(selector)
  return { clientX: r.left + r.width / 2, clientY: r.top + 2 }
}
const down = (selector: string) =>
  triggerEvent(selector, 'pointerdown', { pointerId: 1, button: 0, ...center(selector) })
const move = (at: { clientX: number; clientY: number }) =>
  triggerEvent(document, 'pointermove', { pointerId: 1, ...at })
const up = (at: { clientX: number; clientY: number }) =>
  triggerEvent(document, 'pointerup', { pointerId: 1, ...at })

/** Starts a drag of a card: a press at its center, then a move of 5 px down. */
async function pickUp(id: string) {
  const start = center(card(id))
  await down(card(id))
  await move({ ...start, clientY: start.clientY + 5 })
}

/** The px that a card is away from its place in the lane list: the shift that opens the gap. */
const shiftOf = (id: string) => Math.round(box(wrap(id)).top - box(card(id)).top)
const near = (a: number, b: number) => Math.abs(a - b) <= 1

const STEPS = [{ id: 'step-0' }, { id: 'step-1' }]
const hasSteps = (issue: Issue) => issue.id.endsWith('-1')

module('Board | drop gap', function (hooks) {
  setupRenderingTest(hooks)

  test('the default is the drop line: no gap, no slot, and no gap attribute', async function (assert) {
    const data = new IssueBoard(makeIssues(3))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <EngineIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    assert.dom('.lt-board').doesNotHaveAttribute('data-drop-place')
    await pickUp('todo-0')
    await move(above(card('doing-1')))
    assert.dom(`${lane('doing')} .lt-board-drop-line`).exists('the drop line shows')
    assert.dom('.lt-board-drop-slot').doesNotExist('no slot')
    assert.dom(wrap('todo-0')).doesNotHaveAttribute('data-drag-source')
    assert.strictEqual(getComputedStyle(find(wrap('todo-0'))!).visibility, 'visible')
    for (const id of ['todo-1', 'todo-2', 'doing-0', 'doing-1', 'doing-2'])
      assert.strictEqual(shiftOf(id), 0, `${id} does not move`)
    assert.dom(wrap('doing-1')).hasAttribute('style', 'touch-action: none')
    await up(above(card('doing-1')))
    assert.deepEqual(laneIds('doing'), ['doing-0', 'todo-0', 'doing-1', 'doing-2'])
    await a11yAuditChecked()
  })

  test('the gap: the source card leaves the flow, the cards open a gap, and a slot is at the gap', async function (assert) {
    const data = new IssueBoard(makeIssues(3))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <GapIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    assert.dom('.lt-board').hasAttribute('data-drop-place', 'gap')
    assert.dom('.lt-board-drop-slot').doesNotExist('no slot before a drag')
    const pitch = box(card('todo-0')).height
    const place = box(wrap('todo-0'))

    await pickUp('todo-0')
    assert.dom(wrap('todo-0')).hasAttribute('data-drag-source')
    assert.strictEqual(
      getComputedStyle(find(wrap('todo-0'))!).visibility,
      'hidden',
      'the source card is out of the flow',
    )
    assert.dom('.lt-board-drop-line').doesNotExist('no drop line')
    assert.dom(`${lane('todo')} .lt-board-drop-slot`).exists('the slot is at the old place')
    let slot = box('.lt-board-drop-slot')
    assert.true(near(slot.top, place.top) && near(slot.left, place.left), 'the slot place')
    assert.true(near(slot.height, place.height) && near(slot.width, place.width), 'the slot size')
    assert.strictEqual(shiftOf('todo-1'), 0, 'the gap is at the old place: no card moves')

    await move(above(card('doing-1')))
    assert.dom('.lt-board-drop-slot').exists({ count: 1 })
    assert.dom(`${lane('doing')} .lt-board-drop-slot`).exists('the slot is in the target lane')
    slot = box('.lt-board-drop-slot')
    assert.true(near(slot.top, box(card('doing-1')).top), 'the slot is at the drop place')
    assert.true(near(slot.height, place.height), 'the slot has the height of the dragged card')
    assert.strictEqual(shiftOf('doing-0'), 0, 'the card before the gap stays')
    assert.true(near(shiftOf('doing-1'), pitch), 'the card at the gap moves down')
    assert.true(near(shiftOf('doing-2'), pitch))
    assert.true(near(shiftOf('todo-1'), -pitch), 'the source lane closes the old place')
    assert.true(near(shiftOf('todo-2'), -pitch))
    assert.true(
      el(wrap('doing-1')).style.transform.startsWith('translateY('),
      'the cards move with a transform, which an app can animate',
    )
    assert.strictEqual(
      getComputedStyle(find(wrap('doing-1'))!).transitionDuration,
      '0s',
      'Lattice sets no transition',
    )
    assert.dom('.lt-board-drop-line').doesNotExist()

    await up(above(card('doing-1')))
    assert.deepEqual(data.calls, [{ id: 'todo-0', toLane: 'doing', toIndex: 1, fromLane: 'todo' }])
    assert.deepEqual(laneIds('doing'), ['doing-0', 'todo-0', 'doing-1', 'doing-2'])
    assert.dom('.lt-board-drop-slot').doesNotExist()
    assert.dom('[data-drag-source]').doesNotExist()
    for (const id of ['todo-1', 'todo-2', 'todo-0', 'doing-1', 'doing-2'])
      assert.strictEqual(shiftOf(id), 0, `${id} is at its place after the drop`)
    assert.strictEqual(
      find('.lt-board-live')!.textContent!.trim(),
      'Dropped To do 0 in Doing, position 2 of 4.',
    )
    await a11yAuditChecked()
  })

  test('the gap in the same lane, and in an empty lane', async function (assert) {
    const data = new IssueBoard(makeIssues(3, ['todo']))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <GapIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const pitch = box(card('todo-0')).height
    const second = box(card('todo-1')).top
    await pickUp('todo-0')
    const first = find('.lt-board-drop-slot')
    await move({ ...center(card('todo-0')), clientY: center(card('todo-0')).clientY + 6 })
    assert.strictEqual(find('.lt-board-drop-slot'), first, 'the same place: the same slot element')
    await move(above(card('todo-2')))
    assert.notStrictEqual(find('.lt-board-drop-slot'), first, 'a new place: a new slot element')
    assert.dom('.lt-board-drop-slot').exists({ count: 1 })
    assert.true(near(box('.lt-board-drop-slot').top, second), 'the gap is at the second place')
    assert.true(near(shiftOf('todo-1'), -pitch), 'todo-1 moves up to the old place')
    assert.strictEqual(shiftOf('todo-2'), 0, 'todo-2 is after the gap: it stays')
    await up(above(card('todo-2')))
    assert.deepEqual(data.calls.at(-1), {
      id: 'todo-0',
      toLane: 'todo',
      toIndex: 1,
      fromLane: 'todo',
    })
    assert.deepEqual(laneIds('todo'), ['todo-1', 'todo-0', 'todo-2'])

    await pickUp('todo-2')
    const empty = center(`${lane('done')} .lt-list-scroller`)
    await move(empty)
    assert.dom(`${lane('done')} .lt-board-drop-slot`).exists('a slot in the empty lane')
    assert.true(
      near(box('.lt-board-drop-slot').top, box(`${lane('done')} .lt-list-scroller`).top),
      'the slot is at the top of the empty lane',
    )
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

  test('the slot has the box of the card, not of the option, when the option has a padding', async function (assert) {
    const data = new IssueBoard(makeIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        {{! prettier-ignore }}
        <style>.lt-board .lt-list-item { padding: 6px 8px; }</style>
        <GapIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const place = box(wrap('todo-0'))
    const next = box(wrap('doing-1'))
    await pickUp('todo-0')
    let slot = box('.lt-board-drop-slot')
    assert.true(near(slot.top, place.top) && near(slot.left, place.left), 'the slot place')
    assert.true(near(slot.width, place.width) && near(slot.height, place.height), 'the slot size')
    const preview = box('.lt-board-drag-preview')
    assert.true(near(preview.width, place.width), 'the preview has the width of the card')
    assert.true(near(preview.left, place.left), 'the preview starts at the place of the card')
    await move(above(card('doing-1')))
    slot = box('.lt-board-drop-slot')
    assert.true(near(slot.top, next.top) && near(slot.left, next.left), 'the slot in the lane')
    await up(above(card('doing-1')))
    await a11yAuditChecked()
  })

  test('the gap follows the scroll of a virtual lane, and the lane scrolls at its edge', async function (assert) {
    const data = new IssueBoard([...makeIssues(1, ['todo']), ...makeIssues(100, ['doing'])])
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <GapIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const scroller = find(`${lane('doing')} .lt-list-scroller`)!
    scroller.scrollTop = 400
    await settled()
    assert.true(findAll(`${lane('doing')} .lt-list-item`).length < 100, 'the lane is virtual')
    const view = scroller.getBoundingClientRect()
    const middle = { clientX: view.left + view.width / 2, clientY: view.top + view.height / 2 }

    /** The first card after the gap: the slot is at its place. */
    const firstMoved = () =>
      findAll(`${lane('doing')} .lt-list-item`)
        .sort((a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index')))
        .find(
          option =>
            (option.querySelector<HTMLElement>('.lt-board-card')?.style.transform ?? '') !== '',
        )
    await pickUp('todo-0')
    await move(middle)
    const before = firstMoved()
    assert.true(Number(before?.getAttribute('data-index')) >= 10, 'the gap is in the scrolled part')
    assert.true(
      near(box('.lt-board-drop-slot').top, before!.getBoundingClientRect().top),
      'the slot is at the gap',
    )

    scroller.scrollTop += 160
    await triggerEvent(scroller, 'scroll')
    const after = firstMoved()
    assert.true(
      Number(after?.getAttribute('data-index')) >= Number(before?.getAttribute('data-index')) + 2,
      'after a scroll of four cards, the gap is lower in the data',
    )
    assert.true(
      near(box('.lt-board-drop-slot').top, after!.getBoundingClientRect().top),
      'the slot follows the scroll',
    )

    const top = scroller.scrollTop
    await move({ clientX: middle.clientX, clientY: view.bottom - 4 })
    await waitUntil(() => scroller.scrollTop > top + 40, { timeout: 2000 })
    assert.true(scroller.scrollTop > top + 40, 'the lane scrolls at its bottom edge')
    const gap = Number(firstMoved()?.getAttribute('data-index'))
    await up({ clientX: middle.clientX, clientY: view.bottom - 4 })
    assert.strictEqual(data.calls.length, 1)
    assert.strictEqual(data.calls[0]?.toLane, 'doing')
    assert.true(Math.abs((data.calls[0]?.toIndex ?? -9) - gap) <= 1, 'the drop is at the gap')
    await a11yAuditChecked()
  })

  test('the slot stays in the view of a scrolled virtual lane when the pointer is above its list', async function (assert) {
    const data = new IssueBoard([...makeIssues(1, ['todo']), ...makeIssues(100, ['doing'])])
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        {{! prettier-ignore }}
        <style>.lt-board-drag-preview[data-dropping] { transition: transform 5s linear; }</style>
        <GapIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const scroller = find(`${lane('doing')} .lt-list-scroller`)!
    scroller.scrollTop = 400
    await settled()
    const view = scroller.getBoundingClientRect()
    const first = findAll(`${lane('doing')} .lt-list-item`)
      .map(option => option.getBoundingClientRect())
      .sort((a, b) => a.top - b.top)[0]!
    assert.true(
      first.bottom <= view.top,
      'the first rendered card is an overscan card above the view',
    )

    await pickUp('todo-0')
    // The center of the preview is over the lane title.
    await move(center(`${lane('doing')} .lt-board-lane-title`))
    let slot = box('.lt-board-drop-slot')
    assert.true(
      slot.top >= view.top - 1 && slot.bottom <= view.bottom + 1,
      `over the title: the slot (${slot.top} to ${slot.bottom}) is in the view (${view.top} to ${view.bottom})`,
    )
    assert.true(near(slot.top, view.top), 'the slot is at the top of the view')

    // The center of the preview is above the lanes.
    const over = { clientX: view.left + view.width / 2, clientY: box('.lt-board').top - 30 }
    await move(over)
    slot = box('.lt-board-drop-slot')
    assert.true(near(slot.top, view.top), 'above the lanes: the slot is at the top of the view')

    // The put-down: the preview goes to the slot, not to a point above the view.
    const dropped = up(over)
    await waitUntil(() => find('.lt-board-drag-preview[data-dropping]') !== null, { timeout: 1000 })
    const board = box('.lt-board')
    const root = el('.lt-board')
    const ratio = board.width / root.offsetWidth
    const [, y] = [...el('.lt-board-drag-preview').style.transform.matchAll(/-?[\d.]+/g)].map(
      Number,
    )
    assert.true(
      near((y ?? -99) * ratio + board.top + root.clientTop * ratio, view.top),
      'the preview rests at the top of the view',
    )
    await dropped
    assert.strictEqual(data.calls.length, 1)
    assert.strictEqual(data.calls[0]?.toLane, 'doing')
    await a11yAuditChecked()
  })

  test('the gap with @swimlanes: only the cell of the drop place has the slot', async function (assert) {
    const data = new IssueBoard(makeOwnedIssues(2))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <GapSwimlaneIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const pitch = box(card('ann-todo-0')).height
    await pickUp('ann-todo-0')
    await move(above(card('bob-doing-1')))
    assert.dom('.lt-board-drop-slot').exists({ count: 1 })
    assert.dom(`${cell('bob', 'doing')} .lt-board-drop-slot`).exists('the slot is in the cell')
    assert.dom(cell('bob', 'doing')).hasAttribute('data-drop-target')
    assert.dom(cell('ann', 'doing')).doesNotHaveAttribute('data-drop-target')
    assert.true(near(shiftOf('bob-doing-1'), pitch), 'the cell opens the gap')
    assert.strictEqual(shiftOf('ann-doing-1'), 0, 'the same lane of the other swimlane stays')
    assert.true(near(shiftOf('ann-todo-1'), -pitch), 'the source cell closes the old place')
    assert.strictEqual(shiftOf('bob-todo-1'), 0)
    await up(above(card('bob-doing-1')))
    assert.deepEqual(data.calls, [
      {
        id: 'ann-todo-0',
        toLane: 'doing',
        toIndex: 1,
        fromLane: 'todo',
        toSwimlane: 'bob',
        fromSwimlane: 'ann',
      },
    ])
    assert.dom('.lt-board-drop-slot').doesNotExist()
    await a11yAuditChecked()
  })

  test('the lane of the drop place gets the room of the gap, and the source lane loses it', async function (assert) {
    const data = new IssueBoard(makeIssues(3))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        <GapIssueBoard @data={{data}} @label="Issues" />
      </template>,
    )
    const gapOf = (key: string) => el(lane(key)).style.getPropertyValue('--lt-board-gap')
    assert.dom(lane('todo')).doesNotHaveAttribute('style')
    await pickUp('todo-0')
    assert.strictEqual(gapOf('todo'), '', 'the gap is in the source lane: no change of room')
    await move(above(card('doing-1')))
    const size = el(card('todo-1')).offsetHeight
    assert.true(size >= 40, 'the height that a card takes in its lane')
    assert.strictEqual(gapOf('doing'), `${size}px`)
    assert.strictEqual(gapOf('todo'), `-${size}px`)
    assert.strictEqual(gapOf('done'), '')
    await up(above(card('doing-1')))
    assert.dom(lane('doing')).doesNotHaveAttribute('style')
    await a11yAuditChecked()
  })

  test('a list in a card gets no room of the gap: the card keeps its height during a drag', async function (assert) {
    const data = new IssueBoard(makeIssues(3))
    await render(
      <template>
        <ListStyles />
        <BoardStyles />
        {{! prettier-ignore }}
        <style>.lt-board-card .lt-list-root { block-size: auto; } .lt-board-card .lt-list { block-size: 60px; }</style>
        <LatticeBoard
          @items={{data.issues}}
          @label="Issues"
          @getItemId={{issueId}}
          @lanes={{STATUSES}}
          @laneOf={{statusOf}}
          @laneLabel={{statusLabel}}
          @onMove={{data.move}}
          @estimateSize={{40}}
          @dropPlace="gap"
          as |issue|
        >
          <div class="issue" style="box-sizing: border-box; padding: 0.25rem">
            {{issue.title}}
            {{#if (hasSteps issue)}}
              <LatticeList @items={{STEPS}} @label="Steps" @estimateSize={{20}} as |step|>
                <div style="block-size: 20px">{{step.id}}</div>
              </LatticeList>
            {{/if}}
          </div>
        </LatticeBoard>
      </template>,
    )
    const inner = (id: string) => el(`${wrap(id)} .lt-list-sizer`)
    const margin = (id: string) => getComputedStyle(inner(id)).marginBlockEnd
    const heights = () => ['todo-1', 'doing-1'].map(id => box(wrap(id)).height)
    const before = heights()
    assert.deepEqual([margin('todo-1'), margin('doing-1')], ['0px', '0px'], 'no drag: no margin')

    await pickUp('todo-0')
    await move(center(`${lane('doing')} .lt-board-lane-title`))
    assert.notStrictEqual(el(lane('doing')).style.getPropertyValue('--lt-board-gap'), '')
    assert.notStrictEqual(el(lane('todo')).style.getPropertyValue('--lt-board-gap'), '')
    assert.notStrictEqual(
      getComputedStyle(el(`${lane('doing')} > .lt-list-root .lt-list-sizer`)).marginBlockEnd,
      '0px',
      'the list of the lane gets the room of the gap',
    )
    assert.strictEqual(margin('doing-1'), '0px', 'the list in a card of the target lane')
    assert.strictEqual(margin('todo-1'), '0px', 'the list in a card of the source lane')
    assert.deepEqual(heights(), before, 'the cards keep their height')
    await triggerEvent(document, 'pointercancel', { pointerId: 1 })
    await a11yAuditChecked()
  })
})
