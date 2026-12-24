// Plans for the timeline tests and stories (ADR 0031). The axis counts points; no date shows.
import type { TOC } from '@ember/component/template-only'
import type { TimelineBand, TimelineItem } from '@ember-lattice/ember'

export interface Task extends TimelineItem {
  title: string
}

/**
 * A small plan: three groups, four blocker links, two ranges, one bar of each tone. WI-9 is the
 * last item, but it goes to the rows of its group, Kiln.
 */
export function makePlan(): Task[] {
  return [
    {
      id: 'WI-1',
      title: 'Move to the newest tools',
      group: 'Kiln',
      start: 0,
      end: 2,
      range: { from: 0, to: 4 },
      tone: 'done',
      critical: true,
    },
    {
      id: 'WI-3',
      title: 'The tree',
      group: 'Kiln',
      start: 2,
      end: 5,
      after: ['WI-1'],
      tone: 'review',
    },
    {
      id: 'WI-4',
      title: 'Harness tests',
      group: 'Kiln',
      start: 2,
      end: 7,
      after: ['WI-1'],
      critical: true,
      range: { from: 2, to: 10 },
    },
    { id: 'WI-2', title: 'Widen the harness', group: 'Tools', start: 0, end: 5 },
    { id: 'WI-8', title: 'A list for a diff', group: 'Lattice', start: 0, end: 5, tone: 'review' },
    {
      id: 'WI-9',
      title: 'Files changed',
      group: 'Kiln',
      start: 7,
      end: 10,
      after: ['WI-4', 'WI-8'],
      critical: true,
    },
  ]
}

/** The band of the small plan: where the plan ends, with its median and the medians alone. */
export const PLAN_BAND: TimelineBand = {
  label: 'The plan ends',
  note: '2,000 runs of the ranges',
  from: 9,
  to: 14,
  marks: [
    { at: 9, label: 'min 9', shape: 'none' },
    { at: 11, label: 'median 11', shape: 'line' },
    { at: 10, label: 'the medians alone 10', shape: 'diamond' },
    { at: 14, label: 'max 14', shape: 'none' },
  ],
}

const GROUPS = ['Kiln', 'Tools', 'Lattice', 'Joinery', 'Site']

/**
 * A plan of `count` bars in five groups. Each bar waits on the bar before it in its group, so
 * each group is a chain, and each fourth bar has a range.
 */
export function makeLongPlan(count: number): Task[] {
  const ends = new Map<string, { id: string; end: number }>()
  const tasks: Task[] = []
  for (let n = 1; n <= count; n++) {
    const group = GROUPS[n % GROUPS.length]!
    const length = 1 + (n % 5)
    const before = ends.get(group)
    const start = before?.end ?? 0
    const task: Task = {
      id: `WI-${n}`,
      title: `Work item ${n}`,
      group,
      start,
      end: start + length,
      tone: n % 7 === 0 ? 'done' : undefined,
    }
    if (before) task.after = [before.id]
    if (n % 4 === 0) task.range = { from: start + length / 2, to: start + length * 2 }
    ends.set(group, { id: task.id, end: task.end })
    tasks.push(task)
  }
  return tasks
}

/** The row title of a task: its ID and its title. */
export const TaskTitle: TOC<{ Args: { task: Task } }> = <template>
  <b>{{@task.id}}</b>
  {{@task.title}}
</template>

/** A frame of a fixed size: the timeline fills its container. */
export const TimelineFrame: TOC<{ Blocks: { default: [] } }> = <template>
  <div style="inline-size: 800px; block-size: 320px">{{yield}}</div>
</template>

/**
 * The tones of the plan bars. The timeline does not style a tone: the app does. A tone is a
 * tint of a Lattice chart color, so the text keeps its contrast in the light and the dark theme.
 */
export const TimelineTones: TOC<{ Args: object }> = <template>
  <style>
    .lt-timeline-bar[data-tone="done"] {
      --lt-timeline-bar-bg: color-mix(in oklch, var(--lt-chart-2) 22%, var(--lt-bg));
      --lt-timeline-bar-border: var(--lt-chart-2);
    }
    .lt-timeline-bar[data-tone="review"] {
      --lt-timeline-bar-bg: color-mix(in oklch, var(--lt-chart-1) 22%, var(--lt-bg));
      --lt-timeline-bar-border: var(--lt-chart-1);
    }
  </style>
</template>
