// LatticeBoard with `@dropPlace='gap'` (ADR 0036): during a pointer drag the cards open a gap at
// the drop place, and a slot is in the gap. Lattice gives the state hooks. The look and the
// motion are in the styles of this story: Joinery tokens for the lanes and the cards, a tilt of
// the lifted card, a put-down with a transition and a ring on the card that landed. With
// `prefers-reduced-motion`, there is no motion. Each render gets new data.
import Component from '@glimmer/component'
import { LatticeBoard } from '@ember-lattice/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'
import type { PlayContext } from '@jig-ts/ember'
import { drag, query, until } from '../play.ts'
import Surface from '../surface.gts'
import { IssueBoard, makeIssues, statusOf } from 'test-app/board/fixtures'
import type { Issue, Status } from 'test-app/board/fixtures'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'

type OnMove = (issue: Issue, toLane: Status, toIndex: number, fromLane: Status) => unknown

class GapBoard extends Component<{
  Args: { label: string; count: number; gap: boolean; onMove: OnMove }
}> {
  data = new IssueBoard(makeIssues(this.args.count))

  get dropPlace() {
    return this.args.gap ? 'gap' : 'line'
  }

  move = (issue: Issue, toLane: Status, toIndex: number, fromLane: Status) => {
    this.args.onMove(issue, toLane, toIndex, fromLane)
    return this.data.move(issue, toLane, toIndex, fromLane)
  }

  <template>
    <ListStyles />
    <BoardStyles />
    {{! prettier-ignore }}
    <style>
      /* The look: Joinery tokens. */
      .gap-story .lt-board { gap: 0.75rem; background: transparent; color: var(--foreground); }
      .gap-story .lt-board-lane {
        inline-size: 220px;
        padding: 0.5rem;
        border: 0;
        border-radius: calc(var(--radius) + 4px);
        background: var(--muted);
      }
      .gap-story .lt-board-lane-title { padding: 0.25rem 0.375rem 0.5rem; background: transparent; color: var(--foreground); font-weight: 600; }
      .gap-story .lt-list-root { inline-size: auto; background: transparent; }
      .gap-story .lt-list-item { padding-block: 4px; }
      .gap-story .gap-card {
        box-sizing: border-box;
        block-size: 44px;
        padding: 0.75rem;
        border: 1px solid var(--border);
        border-radius: var(--radius);
        background: var(--card);
        color: var(--card-foreground);
        box-shadow: 0 1px 2px color-mix(in oklch, black 6%, transparent);
      }
      .gap-story .lt-board-drop-slot {
        border-radius: var(--radius);
        background: color-mix(in oklch, var(--primary) 10%, transparent);
        box-shadow: inset 0 0 0 1.5px color-mix(in oklch, var(--primary) 40%, transparent);
      }
      .gap-story .lt-board-drag-preview { opacity: 1; background: transparent; box-shadow: none; }

      /* The motion: the hooks of Lattice, and the transitions of the app. */
      .gap-story .lt-board-lane { transition: background 180ms; }
      .gap-story .lt-board-lane[data-drop-target] { background: color-mix(in oklch, var(--primary) 10%, var(--muted)); }
      .gap-story .lt-board[data-drag-phase] .lt-board-card { transition: transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1); }
      .gap-story .lt-board-drag-preview > .gap-card {
        box-shadow: 0 2px 6px color-mix(in oklch, black 8%, transparent), 0 22px 44px -10px color-mix(in oklch, black 30%, transparent);
        transform: rotate(calc(var(--lt-board-drag-tilt) * 6deg)) scale(1.04);
        transition: transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 200ms;
      }
      .gap-story .lt-board-drag-preview[data-dropping] { transition: transform 230ms cubic-bezier(0.2, 0.8, 0.2, 1); }
      .gap-story .lt-board-drag-preview[data-dropping] > .gap-card {
        box-shadow: 0 1px 2px color-mix(in oklch, black 6%, transparent);
        transform: none;
      }
      .gap-story .lt-board-card[data-landed] > .gap-card { animation: gap-story-land 550ms cubic-bezier(0.2, 0.8, 0.2, 1); }
      @keyframes gap-story-land {
        0% { box-shadow: 0 0 0 3px color-mix(in oklch, var(--primary) 40%, transparent); }
        35% { transform: scale(0.988); }
      }
      @media (prefers-reduced-motion: reduce) {
        .gap-story .lt-board-lane,
        .gap-story .lt-board-card,
        .gap-story .lt-board-card > .gap-card,
        .gap-story .lt-board-drag-preview,
        .gap-story .lt-board-drag-preview > .gap-card { transition: none; animation: none; }
      }
    </style>
    <Surface
      @title="Drop gap"
      @caption="Drag a card. The other cards move to open a gap at the drop place."
    >
      <div class="gap-story">
        <LatticeBoard
          @items={{this.data.issues}}
          @label={{@label}}
          @laneOf={{statusOf}}
          @onMove={{this.move}}
          @estimateSize={{52}}
          @dropPlace={{this.dropPlace}}
          as |b|
        >
          <b.Lane @key="todo" @label="To do" />
          <b.Lane @key="doing" @label="Doing" />
          <b.Lane @key="done" @label="Done" />
          <b.Card as |issue|><div class="gap-card">{{issue.title}}</div></b.Card>
        </LatticeBoard>
      </div>
    </Surface>
  </template>
}

export const story = {
  name: 'Lattice/Board/Drop gap',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Issues by status' },
    count: { type: 'number', label: 'Cards in each lane', defaultValue: 3, min: 2, max: 20 },
    gap: { type: 'boolean', label: 'Drop place: gap', defaultValue: true },
  }),
  actions: createStoryActions({
    onMove: (issue: Issue, toLane: Status, toIndex: number) =>
      `move ${issue.id} to ${toLane} at ${toIndex}`,
  }),
  play: async ({ element, step }: PlayContext) => {
    const card = (id: string) => `.lt-list-item[data-item-id="${id}"]`
    await step('the board shows the drop place as a gap', async () => {
      if (query(element, '.lt-board').dataset['dropPlace'] !== 'gap')
        throw new Error('the board has no data-drop-place="gap"')
    })
    await step('a drag moves the To do 0 card into the Doing lane, before Doing 1', async () => {
      const target = query(element, card('doing-1')).getBoundingClientRect()
      await drag(query(element, card('todo-0')), {
        x: target.left + target.width / 2,
        y: target.top + 2,
      })
      const moved = `.lt-board-lane[data-lane="doing"] ${card('todo-0')}`
      await until(() => element.querySelector(moved) !== null, 'the card in Doing', 120)
      const ids = [...element.querySelectorAll('.lt-board-lane[data-lane="doing"] .lt-list-item')]
        .sort((a, b) => Number(a.getAttribute('data-index')) - Number(b.getAttribute('data-index')))
        .map(item => item.getAttribute('data-item-id'))
      if (ids[1] !== 'todo-0') throw new Error(`the Doing lane is ${ids.join(', ')}`)
    })
    await step('the preview and the slot go away, and the card landed', async () => {
      await until(
        () => element.querySelector('.lt-board-drag-preview, .lt-board-drop-slot') === null,
        'no preview and no slot',
      )
      if (element.querySelector(`${card('todo-0')} .lt-board-card[data-landed]`) === null)
        throw new Error('the dropped card has no data-landed')
    })
  },
}

export const template = <template>
  <GapBoard
    @label={{story.props.label}}
    @count={{story.props.count}}
    @gap={{story.props.gap}}
    @onMove={{story.actions.onMove}}
  />
</template>
