// The body rows of LatticeGrid: the data rows, the detail rows, the skeleton rows and the total row.
import Component from '@glimmer/component'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import type { SafeString } from '@ember/template'
import type { TOC } from '@ember/component/template-only'
import type { ComponentLike } from '@glint/template'
import type { LatticeLocale } from '@ember-lattice/core'
import type LatticeGrid from './lattice-grid.gts'
import type { GridRow, GridRowComponentSignature } from './types.ts'
import {
  MAX_ROW_SIZE,
  MIN_ROW_SIZE,
  asDetail,
  asRowView,
  asSkeleton,
  cellOf,
  cellText,
  isPinned,
} from './views.ts'
import type { ColumnSlot, DetailView, RowView, SkeletonView } from './views.ts'

const rowNumberOf = (index: number) => index + 1

/** True for an open group row or tree row. */
const isOpen = (view: RowView) => view.group?.expanded ?? view.expanded === 'true'

/** A one-item list, so `{{#each}}` keys a full cell by its row ID. */
const keyed = (id: string) => [id]

/** The first cell of the total row shows the `grid.totalRow` text when its column has no total. */
const totalText = (row: GridRow, slot: ColumnSlot, l: LatticeLocale) => {
  const text = cellText(row, slot.column, l.locale)
  return text === '' && slot.aria === 1 ? l.t('grid.totalRow') : text
}

const selectedOf = (row: GridRow) => {
  if (!row.getIsSelected) return undefined
  return row.getIsSelected() ? 'true' : 'false'
}

/** The rendered columns of a row, each after its spacer. The block renders the cell. */
export const RowSlots: TOC<{ Args: { grid: LatticeGrid }; Blocks: { default: [ColumnSlot] } }> =
  <template>
    {{#each @grid.layout.slots key='key' as |slot|}}
      {{#if slot.rendered}}
        {{#if slot.gap}}
          <div class='lt-spacer' aria-hidden='true' style={{slot.gap}}></div>
        {{/if}}
        {{yield slot}}
      {{/if}}
    {{/each}}
    {{#if @grid.layout.tail}}
      <div class='lt-spacer' aria-hidden='true' style={{@grid.layout.tail}}></div>
    {{/if}}
  </template>

/** The one cell of a full-width row or a detail row, across all columns. */
const FullWidthCell: TOC<{
  Args: {
    grid: LatticeGrid
    ariaRow: number
    component: ComponentLike<GridRowComponentSignature> | undefined
    row: GridRow
  }
}> = <template>
  <div
    class='lt-cell lt-full-width-cell'
    role='gridcell'
    aria-colindex='1'
    aria-colspan={{@grid.colCount}}
    {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
    tabindex={{@grid.rowTabIndex @ariaRow}}
    style={{@grid.fullWidthStyle}}
  >
    {{#if @component}}<@component @row={{@row}} />{{/if}}
  </div>
</template>

/** The separator in the row header: a drag or an arrow key resizes the row. */
const RowResizeHandle: TOC<{ Args: { grid: LatticeGrid; view: RowView } }> = <template>
  <div
    class='lt-row-resize-handle'
    role='separator'
    aria-orientation='horizontal'
    aria-valuenow={{@grid.heightAt @view.index}}
    aria-valuemin={{MIN_ROW_SIZE}}
    aria-valuemax={{MAX_ROW_SIZE}}
    aria-label={{@grid.l.t 'grid.resizeRow' row=(rowNumberOf @view.index)}}
    tabindex='-1'
    {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A drag starts when the pointer goes down. }}
    {{on 'pointerdown' (fn @grid.onRowResizeStart @view.row @view.index)}}
    {{on 'keydown' (fn @grid.onRowResizeKey @view.row @view.index)}}
    {{on 'click' @grid.stopClick}}
    {{on 'dblclick' (fn @grid.onRowResizeDoubleClick @view.row)}}
  ></div>
</template>

/** The toggle of a group row or a tree row with sub rows. */
const RowToggle: TOC<{ Args: { grid: LatticeGrid; view: RowView } }> = <template>
  <button
    type='button'
    class='lt-group-toggle'
    tabindex='-1'
    aria-label={{if (isOpen @view) (@grid.l.t 'grid.collapse') (@grid.l.t 'grid.expand')}}
    {{on 'click' (fn @grid.toggleGroup @view.index)}}
  ></button>
</template>

/** The toggle of the detail row of a master row. */
const DetailToggle: TOC<{ Args: { grid: LatticeGrid; row: GridRow } }> = <template>
  <button
    type='button'
    class='lt-group-toggle lt-detail-toggle'
    tabindex='-1'
    aria-label={{@grid.l.t 'grid.details'}}
    aria-expanded={{if (@grid.isDetailOpen @row) 'true' 'false'}}
    {{on 'click' (fn @grid.toggleDetail @row)}}
  ></button>
</template>

/** The place of a cell that a merged cell covers: a spacer, or nothing in the row of the merge. */
const CoveredCell: TOC<{ Args: { spacer: SafeString | null } }> = <template>
  {{#if @spacer}}
    <div class='lt-spacer' aria-hidden='true' style={{@spacer}}></div>
  {{/if}}
</template>

/** The cells of a data row. A cell makes no component of its own: a scroll renders many cells. */
class RowCells extends Component<{
  Args: { grid: LatticeGrid; view: RowView; slot: number; ariaRow: number }
}> {
  /** The first cell of a group row holds the toggle and the group label. */
  groupCell = (aria: number) => this.args.view.group !== undefined && aria === 1

  /** The first cell of a tree row with sub rows holds the toggle, then the value. */
  treeCell = (aria: number) => this.args.view.treeToggle && aria === 1

  /** With `@detailRow`, the first cell of a master row holds the detail toggle. */
  detailCell = (aria: number) => aria === 1 && this.args.grid.hasDetail(this.args.view.row)

  <template>
    <RowSlots @grid={{@grid}} as |slot|>
      {{#let (@grid.spanOf @view.row slot) as |merge|}}
        {{#if merge.covered}}
          <CoveredCell @spacer={{merge.spacer}} />
        {{else}}
          <div
            class='lt-cell'
            role={{if slot.rowNumber 'rowheader' 'gridcell'}}
            aria-colindex={{slot.aria}}
            aria-rowspan={{merge.rowSpan}}
            aria-colspan={{merge.colSpan}}
            aria-selected={{@grid.cellSelected @view.index slot.aria}}
            data-range-edge={{@grid.rangeEdge @view.index slot.aria}}
            data-column-id={{slot.column.id}}
            data-pinned={{isPinned slot.pin}}
            data-dirty={{if (@grid.isDirty @view.row slot.column) ''}}
            data-find-match={{@grid.findMatch @view.row slot.column}}
            data-note={{if (@grid.hasNote @view.row slot.column) ''}}
            aria-describedby={{@grid.describedBy @view.index slot @view.row}}
            aria-invalid={{@grid.invalidFor @view.row slot}}
            {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
            tabindex={{@grid.tabIndexFor @ariaRow slot.aria}}
            style={{if merge merge.style slot.style}}
          >
            {{#if (this.groupCell slot.aria)}}
              <RowToggle @grid={{@grid}} @view={{@view}} />
              <span class='lt-group-label'>{{@view.group.label}}</span>
            {{else}}
              {{#if (this.detailCell slot.aria)}}
                <DetailToggle @grid={{@grid}} @row={{@view.row}} />
              {{/if}}
              {{#if slot.rowDrag}}
                <span
                  class='lt-row-drag-handle'
                  aria-hidden='true'
                  {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A drag starts when the pointer goes down. }}
                  {{on 'pointerdown' (fn @grid.onRowDragStart @view.row @view.index)}}
                ></span>
              {{/if}}
              {{#if (this.treeCell slot.aria)}}
                <RowToggle @grid={{@grid}} @view={{@view}} />
              {{/if}}
              {{#if slot.rowNumber}}
                {{rowNumberOf @view.index}}
                {{#if @grid.canResizeRows}}
                  <RowResizeHandle @grid={{@grid}} @view={{@view}} />
                {{/if}}
              {{else if slot.block}}
                {{! The template form: the <:cell> block of the column renders into the anchor. }}
                {{@grid.anchorFor @slot slot}}
              {{else if slot.component}}
                {{#if slot.full}}
                  {{#each (keyed @view.id) key='@identity'}}
                    <slot.component
                      @cell={{cellOf @view.row slot.column}}
                      @row={{@view.row}}
                      @column={{slot.column}}
                      @value={{@grid.valueFor @view.row slot.column}}
                      @state={{@grid.stateFor @view.id slot.column}}
                    />
                  {{/each}}
                {{else}}
                  <slot.component
                    @cell={{cellOf @view.row slot.column}}
                    @row={{@view.row}}
                    @column={{slot.column}}
                    @value={{@grid.valueFor @view.row slot.column}}
                    @state={{@grid.stateFor @view.id slot.column}}
                  />
                {{/if}}
              {{else}}
                {{@grid.textFor @view.row slot.column}}
              {{/if}}
            {{/if}}
            {{#if (@grid.isFillCorner @view.index slot.aria)}}
              <div
                class='lt-fill-handle'
                aria-hidden='true'
                {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A drag starts when the pointer goes down. }}
                {{on 'pointerdown' @grid.onFillStart}}
              ></div>
            {{/if}}
          </div>
        {{/if}}
      {{/let}}
    </RowSlots>
  </template>
}

class LatticeRow extends Component<{
  Args: { grid: LatticeGrid; view: RowView; slot: number }
}> {
  get ariaRow() {
    return this.args.grid.headerRowCount + this.args.view.index + 1
  }

  <template>
    <div
      class='lt-row'
      role='row'
      aria-rowindex={{this.ariaRow}}
      aria-selected={{selectedOf @view.row}}
      aria-level={{@view.level}}
      aria-expanded={{@view.expanded}}
      data-row-id={{@view.id}}
      data-lt-slot={{@slot}}
      data-held={{if @view.held ''}}
      data-sticky={{if @view.sticky ''}}
      data-row-pinned={{@view.pinned}}
      data-index={{@view.index}}
      data-measured={{if @grid.measured ''}}
      style={{@view.style}}
      {{@grid.measureRow @view.index @grid.measured}}
    >
      {{#if @view.fullWidth}}
        <FullWidthCell
          @grid={{@grid}}
          @ariaRow={{this.ariaRow}}
          @component={{@grid.fullWidthComponent}}
          @row={{@view.row}}
        />
      {{else}}
        <RowCells @grid={{@grid}} @view={{@view}} @slot={{@slot}} @ariaRow={{this.ariaRow}} />
      {{/if}}
    </div>
  </template>
}

/** The detail row of a master row: one cell across all columns, with the `@detailRow` component. */
class DetailRow extends Component<{
  Args: { grid: LatticeGrid; view: DetailView; slot: number }
}> {
  get ariaRow() {
    return this.args.grid.headerRowCount + this.args.view.index + 1
  }

  <template>
    <div
      class='lt-row lt-detail-row'
      role='row'
      aria-rowindex={{this.ariaRow}}
      data-row-id={{@view.id}}
      data-lt-slot={{@slot}}
      data-index={{@view.index}}
      data-held={{if @view.held ''}}
      data-measured={{if @grid.measured ''}}
      style={{@view.style}}
      {{@grid.measureRow @view.index @grid.measured}}
    >
      <FullWidthCell
        @grid={{@grid}}
        @ariaRow={{this.ariaRow}}
        @component={{@grid.detailComponent}}
        @row={{@view.master}}
      />
    </div>
  </template>
}

/** A row that is not loaded yet: empty cells with `data-loading`, so the theme can style them. */
class SkeletonRow extends Component<{
  Args: { grid: LatticeGrid; view: SkeletonView; slot: number }
}> {
  get ariaRow() {
    return this.args.grid.headerRowCount + this.args.view.index + 1
  }

  <template>
    <div
      class='lt-row'
      role='row'
      aria-rowindex={{this.ariaRow}}
      aria-busy={{if @view.failed undefined 'true'}}
      aria-level={{@view.level}}
      data-failed={{if @view.failed ''}}
      data-lt-slot={{@slot}}
      data-held={{if @view.held ''}}
      data-measured={{if @grid.measured ''}}
      style={{@view.style}}
    >
      <RowSlots @grid={{@grid}} as |slot|>
        <div
          class='lt-cell'
          {{! eslint-disable-next-line ember/template-require-context-role -- RowSlots has no element. The row is around it. }}
          role='gridcell'
          aria-colindex={{slot.aria}}
          data-column-id={{slot.column.id}}
          data-pinned={{isPinned slot.pin}}
          data-loading
          {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
          tabindex={{@grid.tabIndexFor this.ariaRow slot.aria}}
          style={{slot.style}}
        ></div>
      </RowSlots>
    </div>
  </template>
}

/** The body: one element for each row slot. */
export const GridBody: TOC<{ Args: { grid: LatticeGrid } }> = <template>
  <div class='lt-body' role='rowgroup' style={{@grid.bodyStyle}}>
    {{#each @grid.slots key='@index' as |view index|}}
      {{#if view}}
        {{#let (asRowView view) (asSkeleton view) (asDetail view) as |rowView skeleton detail|}}
          {{#if rowView}}
            <LatticeRow @grid={{@grid}} @view={{rowView}} @slot={{index}} />
          {{else if detail}}
            <DetailRow @grid={{@grid}} @view={{detail}} @slot={{index}} />
          {{else if skeleton}}
            <SkeletonRow @grid={{@grid}} @view={{skeleton}} @slot={{index}} />
          {{/if}}
        {{/let}}
      {{/if}}
    {{/each}}
  </div>
</template>

/** The grand total row of the row model, at the bottom of the view. */
export const TotalRow: TOC<{ Args: { grid: LatticeGrid; row: GridRow } }> = <template>
  <div class='lt-footer' role='rowgroup' style={{@grid.footerStyle}}>
    <div
      class='lt-row lt-total-row'
      role='row'
      aria-rowindex={{@grid.totalAriaRow}}
      style={{@grid.rowWidthStyle}}
    >
      <RowSlots @grid={{@grid}} as |slot|>
        <div
          class='lt-cell'
          {{! eslint-disable-next-line ember/template-require-context-role -- RowSlots has no element. The row is around it. }}
          role='gridcell'
          aria-colindex={{slot.aria}}
          data-column-id={{slot.column.id}}
          data-pinned={{isPinned slot.pin}}
          style={{slot.style}}
        >{{totalText @row slot @grid.l}}</div>
      </RowSlots>
    </div>
  </div>
</template>
