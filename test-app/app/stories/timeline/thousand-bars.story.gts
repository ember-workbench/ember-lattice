// LatticeTimeline: a plan of 1,000 bars in five groups (Kiln Tracker NFR-1). The rows are
// virtual, so the timeline renders only the rows near the view (ADR 0031).
import { LatticeTimeline } from '@ember-lattice/ember'
import { createStoryProps } from '@jig-ts/ember'
import type { PlayContext } from '@jig-ts/ember'
import { query, until } from '../play.ts'
import Surface from '../surface.gts'
import { TaskTitle, TimelineTones, makeLongPlan } from 'test-app/timeline/fixtures'

const plan = makeLongPlan(1000)

export const story = {
  name: 'Lattice/Timeline/1,000 bars',
  props: createStoryProps({
    scale: {
      type: 'number',
      label: 'Px for each point',
      defaultValue: 6,
      min: 2,
      max: 24,
      step: 2,
    },
  }),
  play: async ({ element, step }: PlayContext) => {
    const scroller = query(element, '.lt-timeline-scroller')
    const rendered = (id: string) => element.querySelector(`[data-bar-id="${id}"]`) !== null
    await step('the first render has few rows', async () => {
      const rows = element.querySelectorAll('[data-bar-id]').length
      if (rows === 0 || rows > 60) throw new Error(`${rows} bars render`)
    })
    // WI-1 is the tab stop, so it stays rendered. WI-6 is the next bar of its group.
    await step('a scroll to the end renders the last bar, and not the first bars', async () => {
      await until(() => {
        scroller.scrollTop = scroller.scrollHeight
        scroller.dispatchEvent(new Event('scroll'))
        return rendered('WI-1000') && !rendered('WI-6')
      }, 'the last bar')
    })
  },
}

export const template = <template>
  <TimelineTones />
  <Surface @caption="1,000 bars: scroll down and to the right." @height="400px">
    <LatticeTimeline
      @items={{plan}}
      @label="A plan of 1,000 bars"
      @itemHeader="Work item"
      @axisLabel="Points of difficulty"
      @scale={{story.props.scale}}
      as |task|
    >
      <TaskTitle @task={{task}} />
    </LatticeTimeline>
  </Surface>
</template>
