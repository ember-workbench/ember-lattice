// LatticeTimeline: one tab stop. The arrow keys, Home and End move between the bars, and Enter,
// Space or a click selects a bar (ADR 0031). The bar with the focus stays rendered.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { LatticeTimeline } from '@ember-lattice/ember'
import { TimelineHarness } from '@ember-lattice/test-support'
import { TimelineFrame, makeLongPlan, makePlan } from 'test-app/timeline/fixtures'
import type { Task } from 'test-app/timeline/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

install(QUnit)

class Selection {
  @tracked id: string | null = null
  picked: string[] = []
  select = (task: Task) => {
    this.picked.push(task.id)
    this.id = task.id
  }
}

module('Timeline | keyboard', function (hooks) {
  setupRenderingTest(hooks)

  test('one tab stop; the arrow keys, Home and End move between the bars and skip the group rows', async function (assert) {
    const plan = makePlan()
    await render(
      <template>
        <TimelineFrame>
          <LatticeTimeline @items={{plan}} @label="Plan" as |task|>
            {{task.title}}
          </LatticeTimeline>
        </TimelineFrame>
      </template>,
    )
    const timeline = TimelineHarness.named(ember(), 'Plan')
    assert.strictEqual(await timeline.activeBarId(), 'WI-1', 'the first bar is the tab stop')
    await timeline.bar('WI-1').focus()
    await timeline.press('ArrowDown')
    assert.strictEqual(await timeline.focusedBarId(), 'WI-3')
    await timeline.press('ArrowDown')
    await timeline.press('ArrowDown')
    await timeline.press('ArrowDown')
    assert.strictEqual(await timeline.focusedBarId(), 'WI-2', 'past the group row of Tools')
    assert.strictEqual(await timeline.activeBarId(), 'WI-2', 'the tab stop moves with the focus')
    await timeline.press('End')
    assert.strictEqual(await timeline.focusedBarId(), 'WI-8')
    await timeline.press('ArrowDown')
    assert.strictEqual(await timeline.focusedBarId(), 'WI-8', 'the last bar stays')
    await timeline.press('Home')
    assert.strictEqual(await timeline.focusedBarId(), 'WI-1')
    await timeline.press('ArrowUp')
    assert.strictEqual(await timeline.focusedBarId(), 'WI-1', 'the first bar stays')
    await a11yAuditChecked()
  })

  test('Enter, Space and a click select a bar; @selectedId marks it', async function (assert) {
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
    assert.strictEqual(await timeline.selectedBarId(), null)
    await timeline.bar('WI-4').focus()
    await timeline.press('Enter')
    assert.deepEqual(selection.picked, ['WI-4'])
    assert.strictEqual(await timeline.selectedBarId(), 'WI-4')
    await timeline.press('ArrowDown')
    await timeline.press(' ')
    assert.deepEqual(selection.picked, ['WI-4', 'WI-9'])
    await timeline.select('WI-2')
    assert.deepEqual(selection.picked, ['WI-4', 'WI-9', 'WI-2'])
    assert.strictEqual(await timeline.selectedBarId(), 'WI-2')
    assert.strictEqual(await timeline.activeBarId(), 'WI-2', 'a click moves the tab stop')
    await a11yAuditChecked()
  })

  test('in a plan of 1,000 bars, End renders and focuses the last bar, and it stays rendered', async function (assert) {
    const plan = makeLongPlan(1000)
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
    assert.strictEqual(await timeline.barCount(), 1000)
    const rendered = await timeline.renderedBarIds()
    assert.true(rendered.length > 1 && rendered.length < 60, `${rendered.length} bars render`)
    // WI-1 is the first bar of the first group, and WI-1000 the last bar of the last group.
    await timeline.bar('WI-1').focus()
    await timeline.press('End')
    assert.strictEqual(await timeline.focusedBarId(), 'WI-1000')
    assert.false((await timeline.renderedBarIds()).includes('WI-1'), 'the first rows are gone')
    await timeline.scrollToBar('WI-1')
    const after = await timeline.renderedBarIds()
    assert.true(after.includes('WI-1'), 'the scroll renders the first bars')
    assert.true(after.includes('WI-1000'), 'the bar with the focus stays rendered')
    await a11yAuditChecked()
  })
})
