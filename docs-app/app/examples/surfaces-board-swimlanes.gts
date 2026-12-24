import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { LatticeBoard } from '@ember-lattice/ember'
import { makeOrders, STATUS_LABELS, STATUSES } from './data/orders.ts'
import type { Order, Status } from './data/orders.ts'

type Region = Order['region']

const REGIONS: Region[] = ['North', 'South', 'East', 'West']
const idOf = (order: Order) => String(order.id)
const statusOf = (order: Order) => order.status
const statusLabel = (status: Status) => STATUS_LABELS[status]
const regionOf = (order: Order) => order.region
const cardLabel = (order: Order) => `Order ${order.id}`

export default class SurfacesBoardSwimlanes extends Component {
  @tracked orders = makeOrders(12)

  move = (order: Order, toLane: Status, toIndex: number, _from: Status, toRegion?: Region) => {
    const region = toRegion ?? order.region
    const rest = this.orders.filter(o => o.id !== order.id)
    const inCell = rest.filter(o => o.status === toLane && o.region === region)
    const before = inCell[toIndex]
    rest.splice(before ? rest.indexOf(before) : rest.length, 0, {
      ...order,
      status: toLane,
      region,
    })
    this.orders = rest
  }

  <template>
    <div class='demo-frame demo-board'>
      {{! @swimlanes adds a row for each region. Each row has a cell for each status. }}
      <LatticeBoard
        @items={{this.orders}}
        @label='Orders by status and region'
        @getItemId={{idOf}}
        @lanes={{STATUSES}}
        @laneOf={{statusOf}}
        @laneLabel={{statusLabel}}
        @swimlanes={{REGIONS}}
        @swimlaneOf={{regionOf}}
        @cardLabel={{cardLabel}}
        @onMove={{this.move}}
        @estimateSize={{56}}
        @headingLevel={{3}}
        as |order|
      >
        <div class='demo-card'>
          <strong>Order {{order.id}}</strong>
          <span>{{order.customer}}</span>
        </div>
      </LatticeBoard>
    </div>
  </template>
}
