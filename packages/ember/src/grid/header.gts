// The header rows of LatticeGrid: the column groups, the column headers and the floating filters.
import { fn, hash } from '@ember/helper'
import { on } from '@ember/modifier'
import type { TOC } from '@ember/component/template-only'
import type { ComponentLike } from '@glint/template'
import { PartMode } from './columns/declarations.gts'
import type { GridColumns } from './columns/declarations.gts'
import type LatticeGrid from './lattice-grid.gts'
import { RowSlots } from './rows.gts'
import type { GridColumn, LatticeHeaderSignature } from './types.ts'
import { isPinned, maxSizeOf, minSizeOf } from './views.ts'
import type { ColumnSlot, GroupSlot } from './views.ts'

const sortOf = (column: GridColumn) => {
  if (!column.getCanSort?.()) return undefined
  const sorted = column.getIsSorted?.()
  return sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'
}

const or = (a: unknown, b: unknown) => Boolean(a) || Boolean(b)

/** A row of column group headers. */
export const GroupHeaderRow: TOC<{
  Args: { grid: LatticeGrid; aria: number; cells: GroupSlot[] }
}> = <template>
  <div
    class='lt-row lt-header-row'
    role='row'
    aria-rowindex={{@aria}}
    style={{@grid.rowWidthStyle}}
  >
    {{#each @cells key='key' as |cell|}}
      {{#if cell.header.isPlaceholder}}
        <div class='lt-spacer' aria-hidden='true' style={{cell.style}}></div>
      {{else}}
        <div
          class='lt-header-cell lt-group-header'
          role='columnheader'
          aria-colindex={{cell.aria}}
          aria-colspan={{cell.colSpan}}
          data-column-id={{cell.header.column.id}}
          data-pinned={{isPinned cell.pin}}
          tabindex='-1'
          style={{cell.style}}
        >
          <span class='lt-header-label'>{{cell.label}}</span>
        </div>
      {{/if}}
    {{/each}}
  </div>
</template>

interface HeaderPartSignature {
  Args: { grid: LatticeGrid; slot: ColumnSlot }
  /** The template form: the declarations of the grid, for the `<:header>` blocks. */
  Blocks: { default: [GridColumns<never>] }
}

/** The part after the label: the `<:headerEnd>` block or the header slot component. */
const HeaderEnd: TOC<HeaderPartSignature> = <template>
  {{~#if @slot.headerSlot~}}
    <span class='lt-header-slot'><@slot.headerSlot
        @column={{@slot.column}}
        @grid={{@grid.headerApi}}
      /></span>
  {{~else if @slot.headerEndBlock~}}
    {{~#let
      (hash column=@slot.column label=(@grid.headerLabelFor @slot.column) grid=@grid.headerApi)
      as |ctx|
    ~}}
      <span class='lt-header-slot'>
        {{~! No text node around the block. ~}}
        <PartMode @target={{@slot.column.id}} @part='headerEnd' @ctx={{ctx}} as |g|>{{yield
            g
          }}</PartMode>
        {{~! ~}}
      </span>
    {{~/let~}}
  {{~/if~}}
</template>

/** The separator at the end of a header cell: a drag or an arrow key resizes the column. */
const ResizeHandle: TOC<{ Args: { grid: LatticeGrid; column: GridColumn; size: number } }> =
  <template>
    <div
      class='lt-resize-handle'
      role='separator'
      aria-orientation='vertical'
      aria-valuenow={{@size}}
      aria-valuemin={{minSizeOf @column}}
      aria-valuemax={{maxSizeOf @column}}
      aria-label={{@grid.l.t 'grid.resizeColumn' column=(@grid.headerLabelFor @column)}}
      tabindex='-1'
      {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A drag starts when the pointer goes down. }}
      {{on 'pointerdown' (fn @grid.onResizeStart @column)}}
      {{on 'keydown' (fn @grid.onResizeKey @column)}}
      {{on 'click' @grid.stopClick}}
      {{on 'dblclick' (fn @grid.onResizeDoubleClick @column)}}
    ></div>
  </template>

/** The header cell of a column. */
const LeafHeaderCell: TOC<HeaderPartSignature> = <template>
  <div
    class='lt-header-cell'
    role='columnheader'
    aria-colindex={{@slot.aria}}
    aria-sort={{sortOf @slot.column}}
    data-column-id={{@slot.column.id}}
    data-pinned={{isPinned @slot.pin}}
    aria-label={{if (or @slot.headerSlot @slot.headerEndBlock) (@grid.headerLabelFor @slot.column)}}
    {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
    tabindex={{@grid.tabIndexFor @grid.leafHeaderRow @slot.aria}}
    style={{@slot.style}}
    {{on 'click' (fn @grid.onHeaderClick @slot.column)}}
    {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A drag starts when the pointer goes down. }}
    {{on 'pointerdown' (fn @grid.onHeaderPointerDown @slot.column)}}
  >
    <span class='lt-header-label'>
      {{~#if @slot.headerBlock~}}
        {{~#let
          (hash column=@slot.column label=(@grid.headerLabelFor @slot.column) grid=@grid.headerApi)
          as |ctx|
        ~}}
          <PartMode @target={{@slot.column.id}} @part='header' @ctx={{ctx}} as |g|>{{yield
              g
            }}</PartMode>
        {{~/let~}}
      {{~else if @slot.headerLabel~}}
        <@slot.headerLabel @column={{@slot.column}} @label={{@grid.headerLabelFor @slot.column}} />
      {{~else~}}
        {{@grid.headerLabelFor @slot.column}}
      {{~/if~}}
    </span>
    <HeaderEnd @grid={{@grid}} @slot={{@slot}} as |g|>{{yield g}}</HeaderEnd>
    {{#if (@grid.canResize @slot.column)}}
      <ResizeHandle @grid={{@grid}} @column={{@slot.column}} @size={{@slot.size}} />
    {{/if}}
  </div>
</template>

/** The header row of the columns. */
export const LeafHeaderRow: TOC<{
  Args: { grid: LatticeGrid }
  Blocks: { default: [GridColumns<never>] }
}> = <template>
  <div
    class='lt-row lt-header-row'
    role='row'
    aria-rowindex={{@grid.leafHeaderRow}}
    style={{@grid.rowWidthStyle}}
  >
    <RowSlots @grid={{@grid}} as |slot|>
      <LeafHeaderCell @grid={{@grid}} @slot={{slot}} as |g|>{{yield g}}</LeafHeaderCell>
    </RowSlots>
  </div>
</template>

/** The row of floating filters. */
export const FloatingFilterRow: TOC<{
  Args: { grid: LatticeGrid; filter: ComponentLike<LatticeHeaderSignature> }
}> = <template>
  <div
    class='lt-row lt-header-row lt-floating-row'
    role='row'
    aria-rowindex={{@grid.floatingRow}}
    style={{@grid.rowWidthStyle}}
  >
    <RowSlots @grid={{@grid}} as |slot|>
      <div
        class='lt-header-cell lt-floating-cell'
        {{! eslint-disable-next-line ember/template-require-context-role -- RowSlots has no element. The row is around it. }}
        role='gridcell'
        aria-colindex={{slot.aria}}
        data-column-id={{slot.column.id}}
        data-pinned={{isPinned slot.pin}}
        {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
        tabindex={{@grid.tabIndexFor @grid.floatingRow slot.aria}}
        style={{slot.style}}
      >
        <@filter @column={{slot.column}} @grid={{@grid.headerApi}} />
      </div>
    </RowSlots>
  </div>
</template>
