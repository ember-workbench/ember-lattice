// TimelineHarness drives a real LatticeTimeline (ADR 0031). It reads only the ARIA of the grid
// and the data attributes of its cells and links.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { LatticeTimeline } from '@ember-lattice/ember'
import { TimelineHarness } from '@ember-lattice/test-support'
import {
  PLAN_BAND,
  TaskTitle,
  TimelineFrame,
  makeLongPlan,
  makePlan,
} from 'test-app/timeline/fixtures'
import type { Task } from 'test-app/timeline/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

install(QUnit)

class Selection {
  @tracked id: string | null = null
  select = (task: Task) => (this.id = task.id)
}

module('Test support | TimelineHarness', function (hooks) {
  setupRenderingTest(hooks)

  test('finds a timeline by its name; reads the bars, the groups, the links and the band', async function (assert) {
    const plan = makePlan()
    const band = PLAN_BAND
    await render(
      <template>
        <TimelineFrame>
          <LatticeTimeline @items={{plan}} @label="Plan" @scale={{20}} @band={{band}} as |task|>
            <TaskTitle @task={{task}} />
          </LatticeTimeline>
        </TimelineFrame>
      </template>,
    )
    await assert.harness(TimelineHarness.named(ember(), 'Plan')).isPresent()
    await assert.harness(TimelineHarness.named(ember(), 'Other')).isAbsent()
    const timeline = TimelineHarness.named(ember(), 'Plan')
    assert.strictEqual(await timeline.barCount(), 6)
    assert.deepEqual(await timeline.renderedBarIds(), [
      'WI-1',
      'WI-3',
      'WI-4',
      'WI-9',
      'WI-2',
      'WI-8',
    ])
    assert.deepEqual(await timeline.groups(), ['Kiln', 'Tools', 'Lattice'])
    assert.strictEqual(await timeline.rowTitle('WI-9'), 'WI-9 Files changed')
    assert.strictEqual(await timeline.barText('WI-9'), 'WI-9: 7 to 10')
    assert.strictEqual(await timeline.bar('WI-9').attribute('role'), 'gridcell')
    assert.deepEqual(await timeline.barSpan('WI-9'), { start: 7, end: 10 })
    assert.deepEqual(await timeline.range('WI-1'), { from: 0, to: 4 })
    assert.strictEqual(await timeline.range('WI-2'), null)
    assert.strictEqual(await timeline.tone('WI-3'), 'review')
    assert.true(await timeline.isCritical('WI-9'))
    assert.deepEqual((await timeline.links()).length, 4)
    assert.deepEqual(await timeline.ticks(), ['0', '5', '10'])
    assert.strictEqual((await timeline.band())?.label, 'The plan ends')
    await a11yAuditChecked()
  })

  test('reads the tab stop, the focus and the selection; selects and presses keys', async function (assert) {
    const plan = makePlan()
    const selection = new Selection()
    await render(
      <template>
        <TimelineFrame>
          <LatticeTimeline
            @items={{plan}}
            @label="Plan"
            @selectedId={{selection.id}}
            @onSelect={{selection.select}}
            as |task|
          >
            {{task.title}}
          </LatticeTimeline>
        </TimelineFrame>
      </template>,
    )
    const timeline = TimelineHarness.named(ember(), 'Plan')
    assert.strictEqual(await timeline.band(), null, 'no band')
    assert.strictEqual(await timeline.activeBarId(), 'WI-1')
    assert.strictEqual(await timeline.focusedBarId(), null)
    assert.strictEqual(await timeline.selectedBarId(), null)
    await timeline.select('WI-3')
    assert.strictEqual(await timeline.selectedBarId(), 'WI-3')
    assert.strictEqual(await timeline.focusedBarId(), 'WI-3')
    await timeline.press('ArrowDown')
    assert.strictEqual(await timeline.focusedBarId(), 'WI-4')
    await a11yAuditChecked()
  })

  test('scrolls a bar into the view', async function (assert) {
    const plan = makeLongPlan(400)
    await render(
      <template>
        <TimelineFrame>
          <LatticeTimeline @items={{plan}} @label="Plan" @scale={{4}} as |task|>
            {{task.title}}
          </LatticeTimeline>
        </TimelineFrame>
      </template>,
    )
    const timeline = TimelineHarness.named(ember(), 'Plan')
    assert.false((await timeline.renderedBarIds()).includes('WI-300'))
    await timeline.scrollToBar('WI-300')
    assert.true((await timeline.renderedBarIds()).includes('WI-300'))
    assert.true(await timeline.bar('WI-300').isVisible())
    await a11yAuditChecked()
  })
})
