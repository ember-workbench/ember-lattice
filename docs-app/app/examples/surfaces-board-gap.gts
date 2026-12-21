import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { LatticeBoard } from '@ember-lattice/ember'
import { makeOrders } from './data/orders.ts'
import type { Order, Status } from './data/orders.ts'

const idOf = (order: Order) => String(order.id)
const statusOf = (order: Order) => order.status
const cardLabel = (order: Order) => `Order ${order.id}`

export default class SurfacesBoardGap extends Component {
  @tracked orders = makeOrders(6)

  move = (order: Order, toLane: Status, toIndex: number) => {
    const rest = this.orders.filter(o => o.id !== order.id)
    const inLane = rest.filter(o => o.status === toLane)
    const before = inLane[toIndex]
    rest.splice(before ? rest.indexOf(before) : rest.length, 0, { ...order, status: toLane })
    this.orders = rest
  }

  <template>
    {{! The motion is in the styles of the app. Lattice gives the state hooks only. }}
    {{! prettier-ignore }}
    <style>
      /* The cards slide to open the gap, only during a drag. */
      .demo-gap .lt-board[data-drag-phase] .lt-board-card {
        transition: transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .demo-gap .lt-board-lane[data-drop-target] .lt-list-root {
        background: color-mix(in oklch, var(--primary) 8%, var(--background));
      }
      /* The lifted card: a larger scale, and a tilt in the direction of the move. */
      .demo-gap .lt-board-drag-preview {
        opacity: 1;
        background: transparent;
        box-shadow: none;
      }
      .demo-gap .lt-board-drag-preview > .demo-card {
        box-shadow: 0 12px 28px -8px color-mix(in oklch, black 40%, transparent);
        transform: rotate(calc(var(--lt-board-drag-tilt) * 6deg)) scale(1.04);
        transition: transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 200ms;
      }
      /* The put-down: the board waits for the end of this transition, then it commits. */
      .demo-gap .lt-board-drag-preview[data-dropping] {
        transition: transform 230ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      .demo-gap .lt-board-drag-preview[data-dropping] > .demo-card {
        box-shadow: none;
        transform: none;
      }
      .demo-gap .lt-board-card[data-landed] > .demo-card {
        animation: demo-gap-land 550ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      @keyframes demo-gap-land {
        0% { box-shadow: 0 0 0 3px color-mix(in oklch, var(--primary) 40%, transparent); }
        35% { transform: scale(0.988); }
      }
      @media (prefers-reduced-motion: reduce) {
        .demo-gap .lt-board-card,
        .demo-gap .lt-board-card > .demo-card,
        .demo-gap .lt-board-drag-preview,
        .demo-gap .lt-board-drag-preview > .demo-card {
          transition: none;
          animation: none;
        }
      }
    </style>
    <div class='demo-frame demo-board demo-gap'>
      <LatticeBoard
        @items={{this.orders}}
        @label='Orders, with a gap'
        @getItemId={{idOf}}
        @laneOf={{statusOf}}
        @cardLabel={{cardLabel}}
        @onMove={{this.move}}
        @estimateSize={{56}}
        @dropPlace='gap'
        as |b|
      >
        <b.Lane @key='new' @label='New' />
        <b.Lane @key='packed' @label='Packed' />
        <b.Lane @key='shipped' @label='Shipped' />
        <b.Card as |order|>
          <div class='demo-card'>
            <strong>Order {{order.id}}</strong>
            <span>{{order.customer}}</span>
          </div>
        </b.Card>
      </LatticeBoard>
    </div>
  </template>
}
