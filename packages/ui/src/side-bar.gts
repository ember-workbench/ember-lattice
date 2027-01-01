// The side bar: Joinery Tabs (APG tabs) that open the columns panel and the filters panel.
// A click on the open tab closes the panel, as in AG Grid.
import { fn as partial } from '@ember/helper'
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import Tabs from '@ember-joinery/ember/components/tabs'
import { ColumnsPanel } from './columns-panel.gts'
import { ColumnFilter } from './filter/column-filter.gts'
import type { PivotState } from './pivot-state.ts'
import { localeOf } from './locale.ts'
import type { LocaleArgs } from './locale.ts'
import { canFilter } from './filter/can-filter.ts'
import type { UiTable } from './types.ts'

export type SideBarPanel = 'columns' | 'filters'

export interface SideBarSignature {
  Element: HTMLDivElement
  Args: LocaleArgs & {
    table: UiTable
    /** The panel that is open at first. Default: none. */
    defaultPanel?: SideBarPanel
    /** The zone state of the columns panel, for a server row model (see `ColumnsPanel`). */
    pivot?: PivotState
    onPivotChange?: (state: PivotState) => void
  }
}

export class SideBar extends Component<SideBarSignature> {
  @tracked panel: string = this.args.defaultPanel ?? ''
  private wasOpen = false

  get l() {
    return localeOf(this, this.args.localeText, this.args.locale)
  }

  get filterColumns() {
    return this.args.table.getAllLeafColumns().filter(canFilter)
  }

  select = (value: string) => (this.panel = value)

  /** Before the tabs select on `mousedown` (capture runs first): was this panel open? */
  remember = (value: string) => (this.wasOpen = this.panel === value)

  toggle = (value: string) => {
    if (this.wasOpen && this.panel === value) this.panel = ''
    this.wasOpen = false
  }

  <template>
    <Tabs
      class='lt-side-bar'
      role='region'
      aria-label={{this.l.t 'ui.sideBar.label'}}
      @value={{this.panel}}
      @onValueChange={{this.select}}
      @orientation='vertical'
      @activationMode='manual'
      ...attributes
      as |t|
    >
      <t.List class='lt-side-bar-tabs' aria-label={{this.l.t 'ui.sideBar.label'}}>
        <t.Trigger
          @value='columns'
          data-panel='columns'
          {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- The press comes before the focus, which opens the panel. }}
          {{on 'mousedown' (partial this.remember 'columns') capture=true}}
          {{on 'click' (partial this.toggle 'columns')}}
        >{{this.l.t 'ui.sideBar.columns'}}</t.Trigger>
        <t.Trigger
          @value='filters'
          data-panel='filters'
          {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- The press comes before the focus, which opens the panel. }}
          {{on 'mousedown' (partial this.remember 'filters') capture=true}}
          {{on 'click' (partial this.toggle 'filters')}}
        >{{this.l.t 'ui.sideBar.filters'}}</t.Trigger>
      </t.List>
      <t.Content class='lt-side-bar-panel' @value='columns'>
        <ColumnsPanel
          @table={{@table}}
          @pivot={{@pivot}}
          @onPivotChange={{@onPivotChange}}
          @localeText={{@localeText}}
          @locale={{@locale}}
        />
      </t.Content>
      <t.Content class='lt-side-bar-panel' @value='filters'>
        {{#each this.filterColumns as |column|}}
          <ColumnFilter @column={{column}} @localeText={{@localeText}} @locale={{@locale}} />
        {{/each}}
      </t.Content>
    </Tabs>
  </template>
}
