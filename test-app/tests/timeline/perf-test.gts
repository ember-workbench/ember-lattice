// LatticeTimeline: 1,000 bars (Kiln Tracker NFR-1: a plan of 1,000 bars draws in 100 ms). The
// rows are virtual, so a render draws only the rows near the view. The times go to the log.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { clearRender, find, render, rerender, scrollTo } from '@ember/test-helpers'
import { LatticeTimeline } from '@ember-lattice/ember'
import { TimelineFrame, makeLongPlan } from 'test-app/timeline/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const RUNS = 5
const JUMPS = 50
const median = (values: number[]) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!

module('Timeline | performance', function (hooks) {
  setupRenderingTest(hooks)

  test('1,000 bars: the first render, and 50 viewport jumps', async function (assert) {
    const plan = makeLongPlan(1000)
    const renders: number[] = []
    for (let run = 0; run < RUNS; run++) {
      const start = performance.now()
      await render(
        <template>
          <TimelineFrame>
            <LatticeTimeline @items={{plan}} @label="Plan" @scale={{4}} as |task|>
              {{task.title}}
            </LatticeTimeline>
          </TimelineFrame>
        </template>,
      )
      void document.body.offsetHeight
      renders.push(performance.now() - start)
      if (run < RUNS - 1) await clearRender()
    }
    const scroller = find('.lt-timeline-scroller') as HTMLElement
    const step = scroller.clientHeight
    const jumps: number[] = []
    for (let run = 0; run < RUNS; run++) {
      await scrollTo(scroller, 0, 0)
      const start = performance.now()
      for (let jump = 1; jump <= JUMPS; jump++) {
        scroller.scrollTop = jump * step
        scroller.dispatchEvent(new Event('scroll'))
        await rerender()
        void document.body.offsetHeight
      }
      jumps.push(performance.now() - start)
    }
    const result = {
      renderMedianMs: Math.round(median(renders) * 10) / 10,
      jumpsMedianMs: Math.round(median(jumps) * 10) / 10,
    }
    console.log(`Timeline perf ${JSON.stringify(result)}`)
    assert.true(result.renderMedianMs < 100, `the first render: median ${result.renderMedianMs} ms`)
    assert.dom('.lt-timeline-bar').exists('bars render')
    await a11yAuditChecked()
  })
})
