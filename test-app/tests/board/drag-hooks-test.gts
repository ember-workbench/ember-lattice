// LatticeBoard: the state hooks of a pointer drag (ADR 0036), with the drop line and with the
// gap. The preview has `data-lifted` and a tilt custom property. The lane of the drop place has
// `data-drop-target`. On pointerup the board puts the card down: the preview gets
// `data-dropping`, moves to the drop place, and the board commits after the transition of the
// preview. The dropped card has `data-landed` for a short time.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { tracked } from '@glimmer/tracking'
import {
  find,
  focus,
  render,
  settled,
  triggerEvent,
  triggerKeyEvent,
  waitUntil,
} from '@ember/test-helpers'
import type { TOC } from '@ember/component/template-only'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'
import { EngineIssueBoard, GapIssueBoard, IssueBoard, makeIssues } from 'test-app/board/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const card = (id: string) => `.lt-list-item[data-item-id="${id}"]`
const wrap = (id: string) => `${card(id)} .lt-board-card`
const lane = (key: string) => `.lt-board-lane[data-lane="${key}"]`
const PREVIEW = '.lt-board-drag-preview'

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
const above = (selector: string) => {
  const r = box(selector)
  return { clientX: r.left + r.width / 2, clientY: r.top + 2 }
}
type Point = { clientX: number; clientY: number }
const down = (selector: string) =>
  triggerEvent(selector, 'pointerdown', { pointerId: 1, button: 0, ...center(selector) })
const move = (at: Point) => triggerEvent(document, 'pointermove', { pointerId: 1, ...at })
const up = (at: Point) => triggerEvent(document, 'pointerup', { pointerId: 1, ...at })
/** A pointerup with no wait: the test sees the state in the same task. */
const upNow = (at: Point) =>
  document.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true, ...at }))

async function pickUp(id: string) {
  const start = center(card(id))
  await down(card(id))
  await move({ ...start, clientY: start.clientY + 5 })
}

const tilt = () => Number(el(PREVIEW).style.getPropertyValue('--lt-board-drag-tilt'))
const near = (a: number, b: number) => Math.abs(a - b) <= 1

/** An app style: the put-down of the preview has a transition. */
const PutDown: TOC<{ Args: { time: string } }> = <template>
  {{! prettier-ignore }}
  <style>.lt-board-drag-preview[data-dropping] { transition: transform {{@time}} linear; }</style>
</template>

/** An app style: the preview has a transform transition in all its states. */
const AlwaysOn: TOC<{ Args: { transition: string } }> = <template>
  {{! prettier-ignore }}
  <style>.lt-board-drag-preview { transition: {{@transition}}; }</style>
</template>

/** Makes `prefers-reduced-motion: reduce` match until the returned function runs. */
function reduceMotion(): () => void {
  const real = window.matchMedia
  window.matchMedia = (query: string) => {
    const list = real.call(window, query)
    if (!query.includes('prefers-reduced-motion')) return list
    return Object.create(list, { matches: { value: true } }) as MediaQueryList
  }
  return () => {
    window.matchMedia = real
  }
}

for (const [name, Board] of [
  ['drop line', EngineIssueBoard],
  ['gap', GapIssueBoard],
] as const) {
  module(`Board | drag hooks | ${name}`, function (hooks) {
    setupRenderingTest(hooks)

    test('the preview is lifted, the tilt follows the pointer, and the lane of the drop place is the target', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      assert.dom('.lt-board').doesNotHaveAttribute('data-drag-phase')
      assert.dom('[data-drop-target]').doesNotExist()
      await down(card('todo-0'))
      assert.dom('.lt-board').doesNotHaveAttribute('data-drag-phase', 'a press is not a drag')
      const start = center(card('todo-0'))
      await move({ ...start, clientY: start.clientY + 5 })
      assert.dom(PREVIEW).hasAttribute('data-lifted', '', 'lifted from the start of the drag')
      assert.dom(PREVIEW).doesNotHaveAttribute('data-dropping')
      assert.dom('.lt-board').hasAttribute('data-drag-phase', 'dragging')
      assert.dom(lane('todo')).hasAttribute('data-drop-target')
      assert.strictEqual(tilt(), 0, 'no horizontal move: no tilt')

      await move({ clientX: start.clientX + 60, clientY: start.clientY + 5 })
      assert.strictEqual(tilt(), 1, 'a fast move to the right: the tilt is 1')
      await move({ clientX: start.clientX + 58, clientY: start.clientY + 5 })
      assert.true(tilt() < 0 && tilt() > -1, 'a slow move to the left: a small negative tilt')
      await move({ clientX: start.clientX - 60, clientY: start.clientY + 5 })
      assert.strictEqual(tilt(), -1, 'a fast move to the left: the tilt is -1')
      await waitUntil(() => tilt() === 0, { timeout: 1000 })
      assert.strictEqual(tilt(), 0, 'the tilt goes to 0 when the pointer stops')

      await move(above(card('doing-1')))
      assert.dom(lane('doing')).hasAttribute('data-drop-target')
      assert.dom('[data-drop-target]').exists({ count: 1 }, 'only one lane is the target')
      await move({ clientX: 0, clientY: 0 })
      assert.dom('[data-drop-target]').doesNotExist('out of the lanes: no target')
      await up({ clientX: 0, clientY: 0 })
      assert.deepEqual(data.calls, [], 'a drop out of the lanes is no move')
      assert.dom('.lt-board').doesNotHaveAttribute('data-drag-phase')
      await a11yAuditChecked()
    })

    test('with no transition on the preview, the drop commits at once', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      await pickUp('todo-0')
      const target = above(card('doing-1'))
      await move(target)
      upNow(target)
      assert.strictEqual(data.calls.length, 1, '@onMove runs in the task of the pointerup')
      await settled()
      assert.dom(PREVIEW).doesNotExist()
      await a11yAuditChecked()
    })

    for (const transition of ['transform 100ms', 'all 150ms']) {
      test(`a transition that is always on the preview (${transition}) is not a put-down: the drop commits at once`, async function (assert) {
        const data = new IssueBoard(makeIssues(3))
        await render(
          <template>
            <ListStyles />
            <BoardStyles />
            <AlwaysOn @transition={{transition}} />
            <Board @data={{data}} @label="Issues" />
          </template>,
        )
        await pickUp('todo-0')
        // A drop from a point 20 px to the side: the preview is not at the drop place.
        const at = above(card('doing-1'))
        const target = { clientX: at.clientX + 20, clientY: at.clientY }
        await move(target)
        assert.notStrictEqual(
          getComputedStyle(el(PREVIEW)).transitionDuration,
          '0s',
          'the preview has the transition of the app',
        )
        upNow(target)
        assert.deepEqual(
          data.calls,
          [{ id: 'todo-0', toLane: 'doing', toIndex: 1, fromLane: 'todo' }],
          '@onMove runs one time in the task of the pointerup',
        )
        await settled()
        assert.dom(PREVIEW).doesNotExist()
        assert.dom('.lt-board').doesNotHaveAttribute('data-drag-phase')
        await new Promise(resolve => setTimeout(resolve, 500))
        assert.strictEqual(data.calls.length, 1, 'no second call after the safety time')
        await a11yAuditChecked()
      })
    }

    test('data-dropping adds a transition to one that is always on: the board does not wait', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <AlwaysOn @transition="transform 80ms" />
          <PutDown @time="5s" />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      await pickUp('todo-0')
      const at = above(card('doing-1'))
      const target = { clientX: at.clientX + 20, clientY: at.clientY }
      await move(target)
      upNow(target)
      assert.strictEqual(
        data.calls.length,
        1,
        'the transition was there before data-dropping: no wait',
      )
      await settled()
      await a11yAuditChecked()
    })

    test('the put-down: the preview moves to the drop place, and the board commits after its transition', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <PutDown @time="150ms" />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      await pickUp('todo-0')
      // A drop from a point 20 px to the side: the preview is not at the drop place.
      const at = above(card('doing-1'))
      const target = { clientX: at.clientX + 20, clientY: at.clientY }
      await move(target)
      const place = box(card('doing-1'))
      const dropped = up(target)
      await waitUntil(() => find(`${PREVIEW}[data-dropping]`) !== null, { timeout: 1000 })
      assert.dom(PREVIEW).doesNotHaveAttribute('data-lifted', 'not lifted in the put-down')
      assert.dom('.lt-board').hasAttribute('data-drag-phase', 'dropping')
      assert.dom(lane('doing')).hasAttribute('data-drop-target', '', 'the lane stays the target')
      assert.deepEqual(data.calls, [], 'no commit before the end of the transition')
      assert.strictEqual(tilt(), 0, 'no tilt in the put-down')
      // A move of the pointer in the put-down does nothing.
      void move({ clientX: 0, clientY: 0 })
      await waitUntil(() => find(PREVIEW) === null || near(box(PREVIEW).left, place.left), {
        timeout: 1000,
      })
      await dropped
      assert.deepEqual(data.calls, [
        { id: 'todo-0', toLane: 'doing', toIndex: 1, fromLane: 'todo' },
      ])
      assert.dom(PREVIEW).doesNotExist()
      assert.dom('[data-drop-target]').doesNotExist()
      assert.dom(wrap('todo-0')).hasAttribute('data-landed')
      await a11yAuditChecked()
    })

    test('the preview goes to the drop place in the put-down', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <PutDown @time="5s" />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      await pickUp('todo-0')
      const at = above(card('doing-1'))
      const target = { clientX: at.clientX + 20, clientY: at.clientY }
      await move(target)
      const place = box(card('doing-1'))
      const board = box('.lt-board')
      const ratio = board.width / el('.lt-board').offsetWidth
      const started = performance.now()
      const dropped = up(target)
      await waitUntil(() => find(`${PREVIEW}[data-dropping]`) !== null, { timeout: 1000 })
      const transform = el(PREVIEW).style.transform
      const [x, y] = [...transform.matchAll(/-?[\d.]+/g)].map(Number)
      assert.true(near((x ?? -99) * ratio, place.left - board.left), `the x of ${transform}`)
      assert.true(near((y ?? -99) * ratio, place.top - board.top), `the y of ${transform}`)
      await dropped
      const time = performance.now() - started
      assert.true(time >= 350 && time < 2500, `the safety time ends a long transition (${time} ms)`)
      assert.strictEqual(data.calls.length, 1)
      await a11yAuditChecked()
    })

    test('with prefers-reduced-motion, the drop commits at once', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <PutDown @time="5s" />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      const restore = reduceMotion()
      try {
        await pickUp('todo-0')
        const at = above(card('doing-1'))
        const target = { clientX: at.clientX + 20, clientY: at.clientY }
        await move(target)
        upNow(target)
        assert.strictEqual(data.calls.length, 1, 'no wait for the transition')
      } finally {
        restore()
      }
      await settled()
      assert.dom(PREVIEW).doesNotExist()
      await a11yAuditChecked()
    })

    test('Escape in the put-down cancels the move', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <PutDown @time="5s" />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      await pickUp('todo-0')
      const at = above(card('doing-1'))
      const target = { clientX: at.clientX + 20, clientY: at.clientY }
      await move(target)
      const dropped = up(target)
      await waitUntil(() => find(`${PREVIEW}[data-dropping]`) !== null, { timeout: 1000 })
      await triggerKeyEvent(document, 'keydown', 'Escape')
      await dropped
      assert.dom(PREVIEW).doesNotExist('Escape ends the put-down')
      assert.dom('[data-drop-target]').doesNotExist()
      assert.dom('[data-landed]').doesNotExist()
      assert.deepEqual(data.calls, [], 'no move')
      assert.strictEqual(
        find('.lt-board-live')!.textContent!.trim(),
        'Move canceled. To do 0 is back in To do, position 1 of 3.',
      )
      // The safety time must not commit after the cancel.
      await new Promise(resolve => setTimeout(resolve, 500))
      assert.deepEqual(data.calls, [], 'no move after the safety time')
      await a11yAuditChecked()
    })

    test('pointercancel cancels a drag, and cancels the put-down', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <PutDown @time="5s" />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      await pickUp('todo-0')
      const at = above(card('doing-1'))
      const target = { clientX: at.clientX + 20, clientY: at.clientY }
      await move(target)
      await triggerEvent(document, 'pointercancel', { pointerId: 1, ...target })
      assert.dom(PREVIEW).doesNotExist('pointercancel ends the drag')
      assert.deepEqual(data.calls, [])

      await pickUp('todo-0')
      await move(target)
      const dropped = up(target)
      await waitUntil(() => find(`${PREVIEW}[data-dropping]`) !== null, { timeout: 1000 })
      await triggerEvent(document, 'pointercancel', { pointerId: 1, ...target })
      await dropped
      assert.dom(PREVIEW).doesNotExist('pointercancel ends the put-down')
      assert.deepEqual(data.calls, [], 'no move')
      await a11yAuditChecked()
    })

    test('the board can go away in the put-down', async function (assert) {
      class State {
        @tracked show = true
      }
      const state = new State()
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <PutDown @time="5s" />
          <div style="color: #000; background: #fff">The page</div>
          {{#if state.show}}<Board @data={{data}} @label="Issues" />{{/if}}
        </template>,
      )
      await pickUp('todo-0')
      const at = above(card('doing-1'))
      const target = { clientX: at.clientX + 20, clientY: at.clientY }
      await move(target)
      const dropped = up(target)
      await waitUntil(() => find(`${PREVIEW}[data-dropping]`) !== null, { timeout: 1000 })
      const started = performance.now()
      state.show = false
      await dropped
      assert.true(performance.now() - started < 300, 'the destroy ends the wait')
      assert.dom('.lt-board').doesNotExist()
      await new Promise(resolve => setTimeout(resolve, 500))
      assert.deepEqual(data.calls, [], 'no move after the board is gone')
      await a11yAuditChecked()
    })

    test('the dropped card has data-landed for a short time, after a pointer drop and a keyboard move', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      assert.dom('[data-landed]').doesNotExist()
      await pickUp('todo-0')
      await move(above(card('doing-1')))
      await up(above(card('doing-1')))
      assert.dom('[data-landed]').exists({ count: 1 })
      assert.dom(wrap('todo-0')).hasAttribute('data-landed')
      const started = performance.now()
      await waitUntil(() => find('[data-landed]') === null, { timeout: 2000 })
      const time = performance.now() - started
      assert.true(time > 400 && time < 1500, `data-landed stays for about 600 ms (${time} ms)`)

      await focus(card('doing-0'))
      await triggerKeyEvent(card('doing-0'), 'keydown', ' ')
      await triggerKeyEvent(document.activeElement!, 'keydown', 'ArrowDown')
      assert.dom('[data-landed]').doesNotExist('not before the drop')
      await triggerKeyEvent(document.activeElement!, 'keydown', ' ')
      assert.dom(wrap('doing-0')).hasAttribute('data-landed', '', 'after a keyboard move')
      assert.dom('[data-landed]').exists({ count: 1 })
      await a11yAuditChecked()
    })

    test('a card that lands again in less than 600 ms loses data-landed for one frame, so a CSS animation plays again', async function (assert) {
      const data = new IssueBoard(makeIssues(3))
      await render(
        <template>
          <ListStyles />
          <BoardStyles />
          {{! prettier-ignore }}
          <style>
            @keyframes landed-test { from { opacity: 0.99; } to { opacity: 1; } }
            .lt-board-card[data-landed] { animation: landed-test 300ms; }
          </style>
          <Board @data={{data}} @label="Issues" />
        </template>,
      )
      const keyboardMove = async () => {
        await triggerKeyEvent(document.activeElement!, 'keydown', ' ')
        await triggerKeyEvent(document.activeElement!, 'keydown', 'ArrowDown')
        await triggerKeyEvent(document.activeElement!, 'keydown', ' ')
      }
      const starts: string[] = []
      const onStart = (event: AnimationEvent) => starts.push(event.animationName)
      el('.lt-board').addEventListener('animationstart', onStart)
      await focus(card('doing-0'))
      await keyboardMove()
      assert.dom(wrap('doing-0')).hasAttribute('data-landed', '', 'the first drop')
      await waitUntil(() => starts.length === 1, { timeout: 1000 })

      // Each change of the attribute on the card: true when the card has it after the change.
      const changes: boolean[] = []
      const observer = new MutationObserver(records => {
        for (const record of records)
          if (record.target instanceof HTMLElement && record.target.matches(wrap('doing-0')))
            changes.push(record.target.hasAttribute('data-landed'))
      })
      observer.observe(el('.lt-board'), {
        attributes: true,
        attributeFilter: ['data-landed'],
        subtree: true,
      })
      const started = performance.now()
      await keyboardMove()
      assert.true(performance.now() - started < 600, 'the second drop is in the time of the first')
      await waitUntil(() => starts.length === 2, { timeout: 1000 }).catch(() => undefined)
      observer.disconnect()
      el('.lt-board').removeEventListener('animationstart', onStart)
      assert.true(changes.includes(false), 'the board removes data-landed')
      assert.true(changes.at(-1), 'the board adds data-landed again')
      assert.deepEqual(
        starts,
        ['landed-test', 'landed-test'],
        'the animation of the app plays again',
      )
      assert.dom(wrap('doing-0')).hasAttribute('data-landed')
      assert.dom('[data-landed]').exists({ count: 1 })
      const again = performance.now()
      await waitUntil(() => find('[data-landed]') === null, { timeout: 2000 })
      const time = performance.now() - again
      assert.true(time > 300 && time < 1500, `data-landed stays for about 600 ms more (${time} ms)`)
      await a11yAuditChecked()
    })
  })
}
