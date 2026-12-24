// The viewport row model on LatticeGrid: the grid reports the rows in view, the source sends
// those rows and pushes their changes (plan 5.2). The perf part measures the live update gate.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, scrollTo } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { until } from '../helpers/until.ts'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { arrayDataSource, ViewportRowModel } from '@ember-lattice/data'
import PersonColumns from 'test-app/data/person-columns'
import {
  ControlledSource,
  KeptModel,
  people,
  peopleAllowList,
  serverFeatures,
} from 'test-app/data/fixtures'
import type { Person } from 'test-app/data/fixtures'

const ROW_H = 32
const SCROLLER = '.lt-scroller'
// shortcut: a harness reads ARIA and text, not element identity, so the same-row check reads the DOM.
const row = (ariaRow: number) =>
  document.querySelector(`.lt-body .lt-row[aria-rowindex="${ariaRow}"]`)
const grid = () => GridHarness.named(ember(), 'People')
/** The name in a body row (0-based), or null when the row is not rendered. */
const nameIn = (rowIndex: number) => grid().cellText(rowIndex, 'name')
const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!

function setup(count: number) {
  const inner = arrayDataSource(people(count), peopleAllowList)
  const source = new ControlledSource<Person>(inner)
  source.auto = true
  const kept = new KeptModel(ViewportRowModel.forGrid({ source }))
  return { inner, source, kept }
}

module('Data | viewport row model', function (hooks) {
  setupRenderingTest(hooks)

  test('asks for the rows in view and applies the pushed changes in place', async function (assert) {
    const { inner, source, kept } = setup(1000)
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const model = kept.model
    await until(async () => (await nameIn(0)) === 'Person 0')
    await grid().rowCount().should.equal(1000)
    const first = source.requests[0]!.range
    assert.true('start' in first && first.start === 0 && first.end < 100, 'only the rows in view')

    const element = row(3)
    inner.push({ v: 1, update: [{ id: 1, name: 'Ada', team: 'red', salary: 1 }] })
    await until(async () => (await nameIn(1)) === 'Ada')
    assert.strictEqual(row(3), element, 'the same row element')

    await scrollTo(SCROLLER, 0, 500 * ROW_H)
    await until(async () => (await nameIn(500)) === 'Person 500')
    const last = source.requests.at(-1)!.range
    assert.true('start' in last && last.start > 400, 'a new range after the scroll')
    await a11yAuditChecked()
    model.disconnect()
  })

  test('perf: 1,000 row updates a second, and the dropped frames', async function (assert) {
    const { inner, kept } = setup(1000)
    await render(
      <template>
        <LatticeGrid
          @rowModel={{kept.rowModel}}
          @features={{serverFeatures}}
          @label="People"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <PersonColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const model = kept.model
    await until(async () => (await nameIn(0)) === 'Person 0')
    const frames: number[] = []
    let running = true
    let n = 0
    let rendered = 0
    // The cost of each frame that has updates: from its start to the first task after it. That is
    // the render, the layout and the paint.
    const costs: number[] = []
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = (event: MessageEvent<number>) => costs.push(performance.now() - event.data)
    const tick = (time: number) => {
      frames.push(time)
      if (n > rendered) port2.postMessage(performance.now())
      rendered = n
      if (running) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    // 10 updates every 10 ms: 1,000 updates a second, on the rows in view. A slow browser fires the
    // timer late, so each call sends all the updates that are due.
    const started = performance.now()
    const timer = setInterval(() => {
      const due = performance.now() - started
      while (n < due) {
        const update = Array.from({ length: 10 }, (_, k) => {
          const id = (n + k) % 12
          return { id, name: `Live ${n + k}`, team: 'red', salary: n }
        })
        n += 10
        inner.push({ v: 1, update })
      }
    }, 10)
    await new Promise(resolve => setTimeout(resolve, 2000))
    clearInterval(timer)
    running = false
    port1.close()
    const gaps = frames.slice(1).map((t, i) => t - frames[i]!)
    const dropped = gaps.reduce(
      (sum, gap) => sum + Math.max(Math.round(gap / (1000 / 60)) - 1, 0),
      0,
    )
    const longest = Math.max(...gaps)
    const cost = median(costs)
    console.log(
      `viewport live updates: ${n} updates, ${frames.length} frames, ${dropped} dropped, longest ${longest.toFixed(1)} ms, median cost ${cost.toFixed(1)} ms`,
    )
    assert.true(n >= 1500, `${n} updates sent`)
    // The speed gate: the updates of one frame must fit in the frame (16.7 ms). The median ignores
    // one long stop of a CI runner, which makes a gate on the number of updates or frames unstable.
    assert.true(cost < 15, `the updates of one frame take ${cost.toFixed(1)} ms`)
    assert.ok(true, `dropped frames: ${dropped} (not a gate)`)
    await until(async () => /^Live/.test((await nameIn(0)) ?? ''))
    await a11yAuditChecked()
    model.disconnect()
  })
})
