// The body rows of LatticeGrid: the data rows, the detail rows, the skeleton rows and the total row.
import Component from '@glimmer/component'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import type { TOC } from '@ember/component/template-only'
import type { LatticeLocale } from '@ember-lattice/core'
import type LatticeGrid from './lattice-grid.gts'
import type { GridRow } from './types.ts'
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

const isOpen = (expanded: string | undefined) => expanded === 'true'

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

class LatticeRow extends Component<{
  Args: { grid: LatticeGrid; view: RowView; slot: number }
}> {
  get ariaRow() {
    return this.args.grid.headerRowCount + this.args.view.index + 1
  }

  /** The first cell of a group row holds the toggle and the group label. */
  groupCell = (aria: number) => this.args.view.group !== undefined && aria === 1

  /** The first cell of a tree row with sub rows holds the toggle, then the value. */
  treeCell = (aria: number) => this.args.view.treeToggle && aria === 1

  /** With `@detailRow`, the first cell of a master row holds the detail toggle. */
  detailCell = (aria: number) => aria === 1 && this.args.grid.hasDetail(this.args.view.row)

  toggleDetail = () => this.args.grid.toggleDetail(this.args.view.row)

  toggle = () => this.args.grid.toggleGroup(this.args.view.index)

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
        <div
          class='lt-cell lt-full-width-cell'
          role='gridcell'
          aria-colindex='1'
          aria-colspan={{@grid.colCount}}
          tabindex={{@grid.rowTabIndex this.ariaRow}}
          style={{@grid.fullWidthStyle}}
        >
          {{#let @grid.fullWidthComponent as |FullWidth|}}
            {{#if FullWidth}}<FullWidth @row={{@view.row}} />{{/if}}
          {{/let}}
        </div>
      {{else}}
        {{#each @grid.layout.slots key='key' as |slot|}}
          {{#if slot.rendered}}
            {{#if slot.gap}}
              <div class='lt-spacer' aria-hidden='true' style={{slot.gap}}></div>
            {{/if}}
            {{#let (@grid.spanOf @view.row slot) as |merge|}}
              {{#if merge.covered}}
                {{#if merge.spacer}}
                  <div class='lt-spacer' aria-hidden='true' style={{merge.spacer}}></div>
                {{/if}}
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
                  tabindex={{@grid.tabIndexFor this.ariaRow slot.aria}}
                  style={{if merge merge.style slot.style}}
                >
                  {{#if (this.groupCell slot.aria)}}
                    <button
                      type='button'
                      class='lt-group-toggle'
                      tabindex='-1'
                      aria-label={{if
                        @view.group.expanded
                        (@grid.l.t 'grid.collapse')
                        (@grid.l.t 'grid.expand')
                      }}
                      {{on 'click' this.toggle}}
                    ></button>
                    <span class='lt-group-label'>{{@view.group.label}}</span>
                  {{else}}
                    {{#if (this.detailCell slot.aria)}}
                      <button
                        type='button'
                        class='lt-group-toggle lt-detail-toggle'
                        tabindex='-1'
                        aria-label={{@grid.l.t 'grid.details'}}
                        aria-expanded={{if (@grid.isDetailOpen @view.row) 'true' 'false'}}
                        {{on 'click' this.toggleDetail}}
                      ></button>
                    {{/if}}
                    {{#if slot.rowDrag}}
                      <span
                        class='lt-row-drag-handle'
                        aria-hidden='true'
                        {{on 'pointerdown' (fn @grid.onRowDragStart @view.row @view.index)}}
                      ></span>
                    {{/if}}
                    {{#if (this.treeCell slot.aria)}}
                      <button
                        type='button'
                        class='lt-group-toggle'
                        tabindex='-1'
                        aria-label={{if
                          (isOpen @view.expanded)
                          (@grid.l.t 'grid.collapse')
                          (@grid.l.t 'grid.expand')
                        }}
                        {{on 'click' this.toggle}}
                      ></button>
                    {{/if}}
                    {{#if slot.rowNumber}}
                      {{rowNumberOf @view.index}}
                      {{#if @grid.canResizeRows}}
                        <div
                          class='lt-row-resize-handle'
                          role='separator'
                          aria-orientation='horizontal'
                          aria-valuenow={{@grid.heightAt @view.index}}
                          aria-valuemin={{MIN_ROW_SIZE}}
                          aria-valuemax={{MAX_ROW_SIZE}}
                          aria-label={{@grid.l.t 'grid.resizeRow' row=(rowNumberOf @view.index)}}
                          tabindex='-1'
                          {{on 'pointerdown' (fn @grid.onRowResizeStart @view.row @view.index)}}
                          {{on 'keydown' (fn @grid.onRowResizeKey @view.row @view.index)}}
                          {{on 'click' @grid.stopClick}}
                          {{on 'dblclick' (fn @grid.onRowResizeDoubleClick @view.row)}}
                        ></div>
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
                      {{on 'pointerdown' @grid.onFillStart}}
                    ></div>
                  {{/if}}
                </div>
              {{/if}}
            {{/let}}
          {{/if}}
        {{/each}}
        {{#if @grid.layout.tail}}
          <div class='lt-spacer' aria-hidden='true' style={{@grid.layout.tail}}></div>
        {{/if}}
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
      <div
        class='lt-cell lt-full-width-cell'
        role='gridcell'
        aria-colindex='1'
        aria-colspan={{@grid.colCount}}
        tabindex={{@grid.rowTabIndex this.ariaRow}}
        style={{@grid.fullWidthStyle}}
      >
        {{#let @grid.detailComponent as |Detail|}}
          {{#if Detail}}<Detail @row={{@view.master}} />{{/if}}
        {{/let}}
      </div>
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
          role='gridcell'
          aria-colindex={{slot.aria}}
          data-column-id={{slot.column.id}}
          data-pinned={{isPinned slot.pin}}
          data-loading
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
