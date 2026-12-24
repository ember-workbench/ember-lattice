// LatticeTimeline: a small plan in three groups, with blocker links, range lines and the band of
// where the plan ends. Click a bar, or move to it with the keys and press Enter (ADR 0031).
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { LatticeTimeline } from '@ember-lattice/ember'
import { createStoryProps } from '@jig-ts/ember'
import type { PlayContext } from '@jig-ts/ember'
import { click, press, query, until } from '../play.ts'
import Surface from '../surface.gts'
import { PLAN_BAND, TaskTitle, TimelineTones, makePlan } from 'test-app/timeline/fixtures'
import type { Task } from 'test-app/timeline/fixtures'

const plan = makePlan()

class PlanDemo extends Component<{ Args: { scale: number; band: boolean } }> {
  @tracked selected: Task | null = null
  select = (task: Task) => (this.selected = task)

  get band() {
    return this.args.band ? PLAN_BAND : undefined
  }

  <template>
    <TimelineTones />
    <Surface
      @caption="Click a bar, or move to it with Tab and the arrow keys, and press Enter."
      @height="320px"
    >
      <LatticeTimeline
        @items={{plan}}
        @label="Plan"
        @itemHeader="Work item"
        @axisLabel="Points of difficulty"
        @scale={{@scale}}
        @band={{this.band}}
        @selectedId={{this.selected.id}}
        @onSelect={{this.select}}
        as |task|
      >
        <TaskTitle @task={{task}} />
      </LatticeTimeline>
    </Surface>
    <p class="story-surface-caption" data-selected>
      {{#if this.selected}}
        Selected:
        {{this.selected.id}},
        {{this.selected.title}}
      {{else}}
        No bar is selected.
      {{/if}}
    </p>
  </template>
}

export const story = {
  name: 'Lattice/Timeline/Plan',
  props: createStoryProps({
    scale: {
      type: 'number',
      label: 'Px for each point',
      defaultValue: 40,
      min: 8,
      max: 80,
      step: 4,
    },
    band: { type: 'boolean', label: 'Show the band', defaultValue: true },
  }),
  play: async ({ element, step }: PlayContext) => {
    const selected = () => query(element, '[data-selected]').textContent ?? ''
    await step('a click selects a bar', async () => {
      await click(query(element, '[data-bar-id="WI-4"]'))
      await until(() => selected().includes('WI-4'), 'WI-4 is selected')
    })
    await step('ArrowDown and Enter select the next bar', async () => {
      await press('ArrowDown')
      await press('Enter')
      await until(() => selected().includes('WI-9'), 'WI-9 is selected')
    })
  },
}

export const template = <template>
  <PlanDemo @scale={{story.props.scale}} @band={{story.props.band}} />
</template>
