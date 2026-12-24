// One column in a drop zone of the columns panel. A value has its aggregate and "show values as".
import { fn as partial } from '@ember/helper'
import { on } from '@ember/modifier'
import type { TOC } from '@ember/component/template-only'
import { X } from 'lucide'
import { asBadge } from '@ember-joinery/ember/components/badge'
import Button from '@ember-joinery/ember/components/button'
import Icon from '@ember-joinery/ember/components/icon'
import NativeSelect from '@ember-joinery/ember/components/native-select'
import type { LatticeLocale } from '@ember-lattice/core'
import { AGGREGATE_FNS } from '@ember-lattice/protocol'
import type { ColumnVO } from '@ember-lattice/protocol'
import type { zoneView } from './pivot-zones.ts'

interface ZoneChipSignature {
  Element: HTMLSpanElement
  Args: {
    chip: ReturnType<typeof zoneView>['chips'][number]
    isValue: boolean
    l: LatticeLocale
    onAggregate: (vo: ColumnVO, aggFunc: string) => void
    onShowAs: (vo: ColumnVO, mode: string) => void
    onRemove: (vo: ColumnVO) => void
  }
}

export const ZoneChip: TOC<ZoneChipSignature> = <template>
  <span
    class='lt-drop-chip'
    role='group'
    aria-label={{@chip.vo.displayName}}
    tabindex='0'
    aria-keyshortcuts='Alt+ArrowUp Alt+ArrowDown'
    data-chip-id={{@chip.id}}
    {{asBadge variant='secondary'}}
    ...attributes
  >
    {{@chip.vo.displayName}}
    {{#if @isValue}}
      <NativeSelect
        @size='sm'
        @value={{@chip.aggFunc}}
        @onValueChange={{partial @onAggregate @chip.vo}}
        aria-label={{@l.t 'ui.columnsPanel.aggregateOf' column=@chip.vo.displayName}}
        as |s|
      >
        {{#each AGGREGATE_FNS as |aggFn|}}
          <s.Option @value={{aggFn}}>{{aggFn}}</s.Option>
        {{/each}}
      </NativeSelect>
      <NativeSelect
        @size='sm'
        @value={{@chip.showAsValue}}
        @onValueChange={{partial @onShowAs @chip.vo}}
        aria-label={{@l.t 'ui.columnsPanel.showAs' column=@chip.vo.displayName}}
        as |s|
      >
        {{#each @chip.showAs as |m|}}
          <s.Option @value={{m.value}}>{{m.label}}</s.Option>
        {{/each}}
      </NativeSelect>
    {{/if}}
    <Button
      @variant='ghost'
      @size='icon-xs'
      type='button'
      aria-label={{@l.t 'ui.columnsPanel.remove' column=@chip.vo.displayName}}
      {{on 'click' (partial @onRemove @chip.vo)}}
    ><Icon @icon={{X}} /></Button>
  </span>
</template>
