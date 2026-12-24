import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { Checkbox, Label, ToggleGroup } from '@ember-joinery/ember'
import { LatticeGrid } from '@ember-lattice/ember'
import { makeOrders, money } from './data/orders.ts'
import type { Order } from './data/orders.ts'

type Density = 'compact' | 'normal' | 'comfortable'

const orders = makeOrders()
const orderId = (order: Order) => String(order.id)

export default class StylesPresets extends Component {
  @tracked density: Density = 'normal'
  @tracked borders = 'rows'
  @tracked zebra = false

  pickDensity = (value: string) => {
    if (value) this.density = value as Density
  }
  pickBorders = (value: string) => {
    if (value) this.borders = value
  }
  setZebra = (checked: boolean | 'indeterminate') => (this.zebra = checked === true)

  <template>
    <div class='demo'>
      <div class='demo-controls'>
        <ToggleGroup
          @type='single'
          @variant='outline'
          @size='sm'
          @value={{this.density}}
          @onValueChange={{this.pickDensity}}
          aria-label='Density'
          as |g|
        >
          <g.Item @value='compact'>Compact</g.Item>
          <g.Item @value='normal'>Normal</g.Item>
          <g.Item @value='comfortable'>Comfortable</g.Item>
        </ToggleGroup>
        <ToggleGroup
          @type='single'
          @variant='outline'
          @size='sm'
          @value={{this.borders}}
          @onValueChange={{this.pickBorders}}
          aria-label='Borders'
          as |g|
        >
          <g.Item @value='none'>No lines</g.Item>
          <g.Item @value='rows'>Rows</g.Item>
          <g.Item @value='cells'>Cells</g.Item>
        </ToggleGroup>
        <Label><Checkbox
            @checked={{this.zebra}}
            @onCheckedChange={{this.setZebra}}
            data-test-zebra
          />
          Zebra</Label>
      </div>
      <div class='demo-frame'>
        {{! The presets are data attributes on .lt-grid. The density also sets the row height. }}
        <LatticeGrid
          @data={{orders}}
          @getRowId={{orderId}}
          @label='Orders'
          @density={{this.density}}
          data-lt-borders={{this.borders}}
          data-lt-zebra={{if this.zebra ''}}
          as |g|
        >
          <g.Column @id='id' @label='Order' @size={{80}} />
          <g.Column @id='customer' @label='Customer' @size={{180}} />
          <g.Column @id='region' @label='Region' @size={{110}} />
          <g.Column @id='total' @label='Total' @size={{110}} @format={{money}} @align='end' />
        </LatticeGrid>
      </div>
    </div>
  </template>
}
