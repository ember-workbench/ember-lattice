// LatticeBoard with `@swimlanes`: issues by status (the lanes) and by owner (the swimlanes). Drag a
// card to a cell of another swimlane, or pick it up with Space. ArrowDown at the end of a cell
// goes to the next swimlane (ADR 0034). Each story render gets new data.
import Component from '@glimmer/component'
import { LatticeBoard } from '@ember-lattice/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'
import type { PlayContext } from '@jig-ts/ember'
import { press, query, until } from '../play.ts'
import {
  IssueBoard,
  IssueCard,
  OWNERS,
  STATUSES,
  issueId,
  makeOwnedIssues,
  ownerLabel,
  ownerOf,
  statusLabel,
  statusOf,
} from 'test-app/board/fixtures'
import type { Issue, Owner, Status } from 'test-app/board/fixtures'
import ListStyles from 'test-app/list/list-styles'
import BoardStyles from 'test-app/board/board-styles'

type OnMove = (issue: Issue, toLane: Status, toIndex: number, toSwimlane?: Owner) => unknown

class SwimlaneBoard extends Component<{ Args: { label: string; onMove: OnMove } }> {
  data = new IssueBoard(makeOwnedIssues(2))

  move = (
    issue: Issue,
    toLane: Status,
    toIndex: number,
    fromLane: Status,
    toSwimlane?: Owner,
    fromSwimlane?: Owner,
  ) => {
    this.args.onMove(issue, toLane, toIndex, toSwimlane)
    return this.data.move(issue, toLane, toIndex, fromLane, toSwimlane, fromSwimlane)
  }

  <template>
    <ListStyles />
    <BoardStyles />
    <LatticeBoard
      @items={{this.data.issues}}
      @label={{@label}}
      @getItemId={{issueId}}
      @lanes={{STATUSES}}
      @laneOf={{statusOf}}
      @laneLabel={{statusLabel}}
      @swimlanes={{OWNERS}}
      @swimlaneOf={{ownerOf}}
      @swimlaneLabel={{ownerLabel}}
      @onMove={{this.move}}
      @estimateSize={{40}}
      as |issue|
    >
      <IssueCard @issue={{issue}} />
    </LatticeBoard>
  </template>
}

export const story = {
  name: 'Lattice/Board/Swimlanes',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Issues by status and owner' },
  }),
  actions: createStoryActions({
    onMove: (issue: Issue, toLane: Status, toIndex: number, toSwimlane?: Owner) =>
      `move ${issue.id} to ${toLane} of ${String(toSwimlane)} at ${toIndex}`,
  }),
  play: async ({ element, step }: PlayContext) => {
    await step('ArrowDown at the end of a cell moves a card to the next swimlane', async () => {
      query(element, '.lt-list-item[data-item-id="ann-todo-1"]').focus()
      for (const key of [' ', 'ArrowDown', ' ']) await press(key)
      const card =
        '.lt-board-swimlane[data-swimlane="bob"] .lt-board-lane[data-lane="todo"] ' +
        '.lt-list-item[data-item-id="ann-todo-1"]'
      await until(() => element.querySelector(card) !== null, 'the card in the Bob swimlane')
    })
  },
}

export const template = <template>
  <SwimlaneBoard @label={{story.props.label}} @onMove={{story.actions.onMove}} />
</template>
