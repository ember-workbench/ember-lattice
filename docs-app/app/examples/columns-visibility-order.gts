import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { fn } from '@ember/helper'
import { Button, Checkbox, Label } from '@ember-joinery/ember'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridState } from '@ember-lattice/ember'
import { makeOrders, money } from './data/orders.ts'
import type { Order } from './data/orders.ts'

const orders = makeOrders()
const orderId = (order: Order) => String(order.id)

/** The checkboxes: the ID and the label of each column. */
const COLUMNS = [
  { id: 'id', label: 'Order' },
  { id: 'customer', label: 'Customer' },
  { id: 'region', label: 'Region' },
  { id: 'items', label: 'Items' },
  { id: 'total', label: 'Total' },
]
const IDS = COLUMNS.map(column => column.id)

export default class VisibilityOrder extends Component {
  // Visibility and order are table state. The app keeps them and gives them to the grid.
  @tracked columnVisibility: Record<string, boolean> = {}
  /** The column order is a list of column IDs. */
  @tracked columnOrder: string[] = IDS

  get state(): GridState {
    return { columnVisibility: this.columnVisibility, columnOrder: this.columnOrder }
  }

  /** A drag of a header changes the order in the grid. The app keeps the new state. */
  onStateChange = (state: GridState) => {
    this.columnVisibility = state['columnVisibility'] as Record<string, boolean>
    this.columnOrder = state['columnOrder'] as string[]
  }

  isVisible = (id: string) => this.columnVisibility[id] !== false

  toggle = (id: string, checked: boolean | 'indeterminate') => {
    this.columnVisibility = { ...this.columnVisibility, [id]: checked === true }
  }

  totalFirst = () => (this.columnOrder = ['total', ...IDS.filter(id => id !== 'total')])
  reset = () => (this.columnOrder = IDS)

  <template>
    <div class='demo'>
      <fieldset class='demo-controls'>
        <legend>Columns</legend>
        {{#each COLUMNS as |column|}}
          <Label>
            <Checkbox
              @checked={{this.isVisible column.id}}
              @onCheckedChange={{fn this.toggle column.id}}
              data-column={{column.id}}
            />
            {{column.label}}
          </Label>
        {{/each}}
      </fieldset>
      <div class='demo-controls'>
        <Button @variant='outline' data-test-total-first {{on 'click' this.totalFirst}}>Total first</Button>
        <Button @variant='outline' data-test-reset {{on 'click' this.reset}}>Reset order</Button>
      </div>
      <div class='demo-frame'>
        <LatticeGrid
          @data={{orders}}
          @getRowId={{orderId}}
          @state={{this.state}}
          @onStateChange={{this.onStateChange}}
          @label='Orders'
          as |g|
        >
          <g.Column @id='id' @label='Order' @size={{80}} />
          <g.Column @id='customer' @label='Customer' @size={{180}} />
          <g.Column @id='region' @label='Region' @size={{110}} />
          <g.Column @id='items' @label='Items' @size={{90}} />
          <g.Column @id='total' @label='Total' @size={{110}} @format={{money}} />
        </LatticeGrid>
      </div>
    </div>
  </template>
}
