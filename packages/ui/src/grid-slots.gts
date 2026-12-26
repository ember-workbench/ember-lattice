// The UI parts for the Grid slots (contract section 9): the column menu for `meta.lattice.header`
// and the floating filter for `@floatingFilter`. The Grid gives a `GridColumn`; an engine column
// is also a `UiColumn`, so each part checks that and renders nothing for other columns.
import type { TOC } from '@ember/component/template-only'
import type { GridColumn, GridHeaderApi } from '@ember-lattice/ember'
import { ColumnMenu } from './column-menu.gts'
import { FloatingFilter } from './filter/floating-filter.gts'
import { canFilter } from './filter/can-filter.ts'
import { asUiColumn } from './types.ts'

interface SlotSignature {
  Args: { column: GridColumn; grid?: GridHeaderApi }
}

/** The column menu in a header cell: `meta: { lattice: { header: GridColumnMenu } }`. */
export const GridColumnMenu: TOC<SlotSignature> = <template>
  {{#let (asUiColumn @column) as |column|}}
    {{#if column}}
      <ColumnMenu @column={{column}} @inGrid={{true}} @grid={{@grid}} />
    {{/if}}
  {{/let}}
</template>

/** The floating filter of a column, for `<LatticeGrid @floatingFilter={{GridFloatingFilter}}>`. */
export const GridFloatingFilter: TOC<SlotSignature> = <template>
  {{#let (asUiColumn @column) as |column|}}
    {{#if column}}
      {{#if (canFilter column)}}
        <FloatingFilter @column={{column}} tabindex='-1' />
      {{/if}}
    {{/if}}
  {{/let}}
</template>
