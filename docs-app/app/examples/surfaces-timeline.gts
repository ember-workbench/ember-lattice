import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { LatticeTimeline } from '@ember-lattice/ember'
import type { TimelineBand, TimelineItem } from '@ember-lattice/ember'

interface Task extends TimelineItem {
  title: string
}

// A plan on an axis of points of difficulty. `after` names the blockers of a task, and `range`
// is its minimum to its maximum. The app gives the start and the end of each bar.
const tasks: Task[] = [
  { id: 'api-1', title: 'Sync endpoint', group: 'Server', start: 0, end: 5, tone: 'done' },
  { id: 'api-2', title: 'Conflict rules', group: 'Server', start: 5, end: 8, after: ['api-1'] },
  { id: 'app-1', title: 'Offline store', group: 'App', start: 0, end: 3, tone: 'done' },
  {
    id: 'app-2',
    title: 'Sync screen',
    group: 'App',
    start: 5,
    end: 10,
    after: ['api-1', 'app-1'],
    range: { from: 4, to: 14 },
    critical: true,
  },
  { id: 'app-3', title: 'Settings', group: 'App', start: 3, end: 5, after: ['app-1'] },
  {
    id: 'app-4',
    title: 'Release build',
    group: 'App',
    start: 10,
    end: 13,
    after: ['app-2', 'api-2'],
    range: { from: 11, to: 16 },
    critical: true,
  },
  { id: 'doc-1', title: 'Sync guide', group: 'Docs', start: 8, end: 10, after: ['api-2'] },
  { id: 'doc-2', title: 'Release notes', group: 'Docs', start: 13, end: 14, after: ['app-4'] },
].map(task => ({ ...task, description: `${task.title}, ${task.start} to ${task.end} points` }))

// The foot row: where the plan ends, from a simulation of the ranges.
const band: TimelineBand = {
  label: 'The plan ends',
  note: 'From 2,000 runs',
  from: 13,
  to: 19,
  marks: [
    { at: 13, label: 'min 13', shape: 'none' },
    { at: 15, label: 'median 15', shape: 'line' },
    { at: 19, label: 'max 19', shape: 'none' },
  ],
}

export default class SurfacesTimeline extends Component {
  @tracked selected: Task | null = null
  select = (task: Task) => (this.selected = task)

  <template>
    <style>
      .timeline-demo {
        display: grid;
        gap: 0.75rem;
        inline-size: 100%;
      }
      .lt-timeline-bar[data-tone='done'] {
        --lt-timeline-bar-bg: color-mix(in oklch, var(--lt-chart-2) 22%, var(--lt-bg));
        --lt-timeline-bar-border: var(--lt-chart-2);
      }
    </style>
    <div class='timeline-demo'>
      <div class='demo-frame demo-frame-tall'>
        <LatticeTimeline
          @items={{tasks}}
          @label='Release plan'
          @itemHeader='Task'
          @axisLabel='Points of difficulty'
          @scale={{36}}
          @headerWidth={{200}}
          @band={{band}}
          @selectedId={{this.selected.id}}
          @onSelect={{this.select}}
          as |task|
        >
          {{task.title}}
        </LatticeTimeline>
      </div>
      <p>
        {{#if this.selected}}
          {{this.selected.title}}
          waits on
          {{#each this.selected.after as |id|}}{{id}} {{else}}nothing{{/each}}.
        {{else}}
          Click a bar, or move to it with Tab and the arrow keys, and press Enter.
        {{/if}}
      </p>
    </div>
  </template>
}
