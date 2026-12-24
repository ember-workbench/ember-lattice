// LatticeTimeline: bars on a number axis, with groups, blocker links, range lines and a band
// (ADR 0031). Each test ends in an axe audit.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, findAll, render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { LatticeTimeline } from '@ember-lattice/ember'
import type { TimelineItem } from '@ember-lattice/ember'
import { TimelineHarness } from '@ember-lattice/test-support'
import { PLAN_BAND, TaskTitle, TimelineFrame, makePlan } from 'test-app/timeline/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

install(QUnit)

/**
 * The left edge and the width of an element, in CSS px from the left edge of another element.
 * The test container is scaled, so client px are not CSS px.
 */
function boxIn(el: HTMLElement, of: HTMLElement) {
  const box = el.getBoundingClientRect()
  const ratio = box.width / el.offsetWidth
  return {
    left: Math.round((box.left - of.getBoundingClientRect().left) / ratio),
    width: Math.round(box.width / ratio),
  }
}

module('Timeline | render', function (hooks) {
  setupRenderingTest(hooks)

  test('a grid of rows: the axis header, a row for each group and each bar, and the band', async function (assert) {
    const plan = makePlan()
    const band = PLAN_BAND
    await render(
      <template>
        <TimelineFrame>
          <LatticeTimeline
            @items={{plan}}
            @label="Plan"
            @itemHeader="Work item"
            @axisLabel="Points of difficulty"
            @scale={{20}}
            @band={{band}}
            as |task|
          >
            <TaskTitle @task={{task}} />
          </LatticeTimeline>
        </TimelineFrame>
      </template>,
    )
    const grid = find('[role="grid"]')!
    assert.strictEqual(grid.getAttribute('aria-label'), 'Plan')
    assert.strictEqual(grid.getAttribute('aria-colcount'), '2')
    // The axis row, three group rows, six bar rows and the band row.
    assert.strictEqual(grid.getAttribute('aria-rowcount'), '11')
    const headers = findAll('[role="columnheader"]').map(h => h.textContent?.trim())
    assert.deepEqual(
      headers.map(h => h?.startsWith('Work item')),
      [true, false],
    )
    assert.true(headers[1]?.startsWith('Points of difficulty'), 'the axis header has its name')

    const timeline = TimelineHarness.named(ember(), 'Plan')
    assert.strictEqual(await timeline.barCount(), 6)
    assert.deepEqual(
      await timeline.renderedBarIds(),
      ['WI-1', 'WI-3', 'WI-4', 'WI-9', 'WI-2', 'WI-8'],
      'the bars of one group are together, in the order of the groups',
    )
    assert.deepEqual(await timeline.groups(), ['Kiln', 'Tools', 'Lattice'])
    assert.strictEqual(await timeline.rowTitle('WI-4'), 'WI-4 Harness tests')
    assert.strictEqual(await timeline.barText('WI-4'), 'WI-4: 2 to 7')
    assert.deepEqual(await timeline.ticks(), ['0', '5', '10'])
    await a11yAuditChecked()
  })

  test('a bar starts at its start and is as long as its points; a range line goes from its minimum to its maximum', async function (assert) {
    const plan = makePlan()
    await render(
      <template>
        <TimelineFrame>
          <LatticeTimeline @items={{plan}} @label="Plan" @scale={{20}} as |task|>
            <TaskTitle @task={{task}} />
          </LatticeTimeline>
        </TimelineFrame>
      </template>,
    )
    const track = find('[data-bar-id="WI-4"]') as HTMLElement
    // The axis starts 16 px into the track, so that the label of its first tick shows whole.
    assert.deepEqual(boxIn(find('[data-bar-id="WI-4"] .lt-timeline-bar') as HTMLElement, track), {
      left: 56,
      width: 100,
    })
    assert.deepEqual(boxIn(find('[data-bar-id="WI-4"] .lt-timeline-range') as HTMLElement, track), {
      left: 56,
      width: 160,
    })
    // The track of each row starts at the same place as the axis.
    assert.strictEqual(
      Math.round(track.getBoundingClientRect().left),
      Math.round(find('.lt-timeline-axis')!.getBoundingClientRect().left),
    )
    const timeline = TimelineHarness.named(ember(), 'Plan')
    assert.deepEqual(await timeline.barSpan('WI-9'), { start: 7, end: 10 })
    assert.deepEqual(await timeline.range('WI-4'), { from: 2, to: 10 })
    assert.strictEqual(await timeline.range('WI-3'), null)
    assert.strictEqual(await timeline.tone('WI-1'), 'done')
    assert.strictEqual(await timeline.tone('WI-4'), null)
    assert.true(await timeline.isCritical('WI-4'))
    assert.false(await timeline.isCritical('WI-3'))
    await a11yAuditChecked()
  })

  test('a link goes from the end of each blocker to the start of the bar that waits on it', async function (assert) {
    const plan: Array<TimelineItem & { title: string }> = [
      ...makePlan(),
      // A blocker that is not in the plan draws no link.
      {
        id: 'WI-20',
        title: 'Waits on an item out of the plan',
        start: 0,
        end: 1,
        after: ['WI-99'],
      },
    ]
    await render(
      <template>
        <TimelineFrame>
          <LatticeTimeline @items={{plan}} @label="Plan" @scale={{20}} as |task|>
            {{task.title}}
          </LatticeTimeline>
        </TimelineFrame>
      </template>,
    )
    const timeline = TimelineHarness.named(ember(), 'Plan')
    assert.deepEqual(await timeline.links(), [
      { from: 'WI-1', to: 'WI-3' },
      { from: 'WI-1', to: 'WI-4' },
      { from: 'WI-4', to: 'WI-9' },
      { from: 'WI-8', to: 'WI-9' },
    ])
    // The link from WI-4 (2 to 7) to WI-9 (7 to 10) starts and ends at the value 7: 16 + 7 * 20.
    const path = find('[data-link="WI-4 WI-9"]')!.getAttribute('d') ?? ''
    const xs = [...path.matchAll(/[MH] ?(-?[\d.]+)/g)].map(m => Number(m[1]))
    assert.strictEqual(xs[0], 156, 'from the end of WI-4')
    assert.strictEqual(xs.at(-1), 156, 'to the start of WI-9')
    await a11yAuditChecked()
  })

  test('the band shows where the plan ends, with its marks', async function (assert) {
    const plan = makePlan()
    const band = PLAN_BAND
    await render(
      <template>
        <TimelineFrame>
          <LatticeTimeline @items={{plan}} @label="Plan" @scale={{20}} @band={{band}} as |task|>
            {{task.title}}
          </LatticeTimeline>
        </TimelineFrame>
      </template>,
    )
    const timeline = TimelineHarness.named(ember(), 'Plan')
    assert.deepEqual(await timeline.band(), {
      label: 'The plan ends',
      from: 9,
      to: 14,
      marks: [
        { at: 9, label: 'min 9', shape: 'none' },
        { at: 11, label: 'median 11', shape: 'line' },
        { at: 10, label: 'the medians alone 10', shape: 'diamond' },
        { at: 14, label: 'max 14', shape: 'none' },
      ],
    })
    const cell = find('.lt-timeline-band-cell') as HTMLElement
    assert.deepEqual(boxIn(find('.lt-timeline-band') as HTMLElement, cell), {
      left: 196,
      width: 100,
    })
    await a11yAuditChecked()
  })

  test('with no groups, each item is one row, and no group row shows', async function (assert) {
    const plan = makePlan().map(({ group: _group, ...task }) => task)
    await render(
      <template>
        <TimelineFrame>
          <LatticeTimeline @items={{plan}} @label="Plan" as |task|>
            {{task.title}}
          </LatticeTimeline>
        </TimelineFrame>
      </template>,
    )
    assert.strictEqual(find('[role="grid"]')!.getAttribute('aria-rowcount'), '7')
    const timeline = TimelineHarness.named(ember(), 'Plan')
    assert.deepEqual(await timeline.groups(), [])
    assert.deepEqual(await timeline.renderedBarIds(), [
      'WI-1',
      'WI-3',
      'WI-4',
      'WI-2',
      'WI-8',
      'WI-9',
    ])
    await a11yAuditChecked()
  })
})
