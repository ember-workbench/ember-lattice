// LatticeGrid: the Grid surface (docs/prd/2026-12-01-m2-grid-contract/index.html). Rows recycle in slots, full cells
// are keyed by row ID, and the active row is held (ADR 0002). Pinned cells are sticky in one
// scroll container (ADR 0004). Above the element height cap, the rows scroll scaled (ADR 0003).
import Component from '@glimmer/component'
import { cached, tracked } from '@glimmer/tracking'
import { assert, warn } from '@ember/debug'
import { getOwner } from '@ember/owner'
import { fn, hash } from '@ember/helper'
import { guidFor } from '@ember/object/internals'
import { on } from '@ember/modifier'
import { renderSettled } from '@ember/renderer'
import { waitForPromise } from '@ember/test-waiters'
import { htmlSafe } from '@ember/template'
import type { SafeString } from '@ember/template'
import { modifier } from 'ember-modifier'
import is from '@sindresorhus/is'
import {
  ScaledScroll,
  VirtualScroll,
  VirtualizerState,
  bindScaledInput,
  sizerSize,
} from '@ember-lattice/virtual'
import type { ComponentLike } from '@glint/template'
import { CellStateStore } from './cell-state.ts'
import { engineRows, shownRanges } from './range-rows.ts'
import { inRange, toHtml, toTsv, tsvRowCount } from './clipboard.ts'
import { moveCell } from './keyboard.ts'
import { GridStateHandle } from './state-host.ts'
import { GridAlignment } from './alignment.ts'
import type { AlignedColumns, AlignedGrid } from './alignment.ts'
import { autoColumns } from './auto-columns.ts'
import { ColumnRegistry } from './columns/registry.ts'
import { duplicateIds, initialStateOf, missingFeatures } from './columns/column-def.ts'
import { DEFAULT_GRID_FEATURES, makeOwnedTable } from './columns/owned-table.ts'
import { Anchors, ForRef, Once, SameForKey } from './columns/memo.ts'
import type { GridState } from './columns/owned-table.ts'
import {
  DeclareMode,
  PartMode,
  PortalMode,
  declaredArgs,
  declaredColumns,
} from './columns/declarations.gts'
import type { BlockCell, Declaration, GridColumns } from './columns/declarations.gts'
import type { LatticeColumnArgs } from './columns/column-def.ts'
import {
  applyFlexWidths,
  autoSizeColumns as autoSizeEngine,
  latticeLocale,
} from '@ember-lattice/core'
import type { LatticeLocale, LatticeLocaleTextOverride } from '@ember-lattice/core'
import type { GridHostState, GridStateTarget } from './state-host.ts'
import type { CellPosition } from './keyboard.ts'
import type {
  GridCell,
  GridChromeApi,
  GridEngineTable,
  GridContextMenuApi,
  GridContextTarget,
  GridEditCell,
  GridColumn,
  GridEditing,
  GridEditTrigger,
  GridFind,
  GridGroupInfo,
  GridHeader,
  GridNotes,
  GridRange,
  GridRow,
  GridRowEditorField,
  GridRowComponentSignature,
  GridRowDrop,
  GridRowModel,
  GridRowMove,
  GridTable,
  LatticeCellSignature,
  LatticeHeaderLabelSignature,
  GridHeaderApi,
  LatticeColumnMeta,
  LatticeHeaderSignature,
  PinSide,
} from './types.ts'

export interface LatticeGridSignature<T = unknown> {
  Element: HTMLDivElement
  Args: {
    /**
     * The engine form: a table from `@ember-lattice/core` `constructTable`. Give `@table` or
     * `@data`, not both.
     */
    table?: GridTable
    /**
     * The template form (ADR 0028): the data rows. The grid makes and owns the table, with the
     * columns that its block declares (`<g.Column>`). A new array shows; no `setOptions` call.
     */
    data?: ReadonlyArray<T>
    /**
     * The template form: more engine features, with their row models (`tableFeatures` keys). The
     * grid has sizing, resizing, sorting, visibility, ordering, pinning and row selection.
     */
    features?: Record<string, unknown>
    /** The template form: the table state of the first render (`initialState`). */
    initialState?: GridState
    /** The template form: the controlled table state, by slice. Give `@onStateChange` too. */
    state?: GridState
    /** The template form: called with the whole table state after each change of a slice. */
    onStateChange?: (state: GridState) => void
    /** The accessible name of the grid. */
    label: string
    /**
     * The fixed row height in px. Default: the computed `--lt-row-height`. `'auto'`: each row
     * has the measured height of its content.
     */
    rowHeight?: number | 'auto'
    /**
     * Fixed heights in px for some rows, by row ID. A row that is not in it has `@rowHeight`.
     * The pinned rows, the row spans and the scroll range use these heights.
     */
    rowSizes?: Readonly<Record<string, number>>
    /**
     * Called when the user resizes a row on its row header (a row number column): `move` for
     * each step of a separator drag, and `end` when the drag stops. A key resize gives `end`. A
     * double click gives `end` with the row height. The grid shows the drag size; after `end`,
     * the row has its `@rowSizes` height again. Without it, the row header has no separator.
     */
    onRowResize?: (rowId: string, size: number, phase: 'move' | 'end') => void
    /** True for a row that renders one cell across all columns, with `@fullWidthRow`. */
    isFullWidthRow?: (row: GridRow) => boolean
    /** The component of a full-width row. */
    fullWidthRow?: ComponentLike<GridRowComponentSignature>
    /** Master/detail: each row gets a toggle that shows this component in a row under it. */
    detailRow?: ComponentLike<GridRowComponentSignature>
    /** The rows that have a detail row. Default: all rows. */
    hasDetail?: (row: GridRow) => boolean
    /** True while the rows load: the loading overlay shows and the grid is `aria-busy`. */
    loading?: boolean
    /** Row drag: a drag handle (`meta.lattice.rowDrag`) or Alt+arrows move a row in this grid. */
    onRowMove?: (move: GridRowMove) => void
    /** A row of another grid is dropped on this grid. */
    onRowDrop?: (drop: GridRowDrop) => void
    /** The number of rows outside the view on each side. Default: 4. */
    overscan?: number
    /**
     * More options of the table that the grid makes, for a feature that has no arg: for example
     * `globalFilterFn` or `autoResetCellSelection`. The grid reads them when it makes the table.
     * With `@table`, give the options to `constructTable`.
     */
    tableOptions?: Record<string, unknown>
    /**
     * The ID of a row. With `@data`: the ID of a data row, as the table option `getRowId`. With
     * `@table`: the ID of a grid row. Default: the table row ID.
     */
    getRowId?: (row: never) => string
    /** Called on Enter or a double click on a data cell that does not open an editor. */
    onCellActivate?: (target: { row: GridRow; column: GridColumn }) => void
    /**
     * A row model from `@ember-lattice/data`. Default: the rows of the table. In the template form,
     * give a function that makes the model from the table that the grid owns, for example
     * `ServerRowModel.forGrid({ source })`. `@data` is then optional.
     */
    rowModel?: GridRowModel<T> | ((table: GridTable) => GridRowModel<T>)
    /**
     * The handle that saves and restores the scroll offset and the active cell, from
     * `LatticeGrid.stateHost()`. Give the same handle to `persistGridState` as `host`.
     */
    stateHost?: GridStateHandle
    /** The editing plug-in: an `EditController` from `@ember-lattice/editing`. */
    editing?: GridEditing
    /**
     * The pointer action that opens a cell editor: `singleClick`, `doubleClick` or `none` (only the
     * keys). A column `meta.lattice.editTrigger` wins. Default: `doubleClick`.
     */
    editTrigger?: GridEditTrigger
    /** True: when the focus leaves the editor for a place outside it, the edit saves. Default: false. */
    stopEditingWhenCellsLoseFocus?: boolean
    /** The density preset on `.lt-grid` (`data-lt-density`). Default: `normal`. */
    density?: 'compact' | 'normal' | 'comfortable'
    /** The find hook: each cell gets `data-find-match` from `matchAt(rowId, columnId)`. */
    find?: GridFind
    /** A floating filter for each column: the grid adds a header row with one for each column. */
    floatingFilter?: ComponentLike<LatticeHeaderSignature>
    /** Called on a right click, Shift+F10 or the ContextMenu key on a body cell. */
    onCellContextMenu?: (target: GridContextTarget) => void
    /**
     * Called when the user resizes a column: with `move` for each step of a separator drag, and
     * with `end` when the drag stops. A key resize and an auto-size (a double click on the
     * separator, `autoSizeColumns`) give `end` only. The size is in CSS px.
     */
    onColumnResize?: (columnId: string, size: number, phase: 'move' | 'end') => void
    /** The external filter: client rows (not pinned rows) that give false do not show. */
    externalFilter?: (row: GridRow) => boolean
    /** The notes hook: a cell with a note has a mark, and hover or focus shows the note. */
    notes?: GridNotes
    /** The alignment of this grid with other grids (`LatticeGrid.alignment()`). */
    aligned?: GridAlignment
    /** The locale of the column type formats (`meta.columnType`) and of the numbers in the text. Default: the owner locale. */
    locale?: string
    /** Locale text that replaces the owner text and the English defaults for this grid (ADR 0024). */
    localeText?: LatticeLocaleTextOverride
  }
  Blocks: {
    /** The template form: the declarations of the columns (`<g.Column>`). They render no element. */
    default: [GridColumns<T>]
    /**
     * The template form: the declarations, when the grid also gets another named block
     * (`<:sideBar>`, for example). Glimmer then needs the declarations in a named block.
     */
    columns: [GridColumns<T>]
    /** The side bar, at the inline end of `div.lt-grid-root`, outside `role=grid`. */
    /**
     * Before `div.lt-grid-root`, in `div.lt-toolbar-region`: a toolbar (`Toolbar` of
     * `@ember-lattice/ui`, for example). It gets the grid API.
     */
    toolbar: [GridChromeApi]
    /** After `div.lt-grid-root`, in `div.lt-status-bar-region`: a status bar. It gets the grid API. */
    statusBar: [GridChromeApi]
    sideBar: [GridChromeApi]
    /** A context menu, in `.lt-overlay`. It gets the request target and the grid actions. */
    contextMenu: [GridContextMenuApi]
  }
}

const DEFAULT_ROW_HEIGHT = 32
const DEFAULT_OVERSCAN = 4
const DEFAULT_COLUMN_SIZE = 150
const MIN_COLUMN_SIZE = 20
const MAX_COLUMN_SIZE = 2000
const RESIZE_STEP = 10
/** The limits of a row height in a row resize: `SIZE_LIMITS.row` of `@ember-lattice/sheet`. */
const MIN_ROW_SIZE = 16
const MAX_ROW_SIZE = 400
const NO_SIZES: Readonly<Record<string, number>> = Object.freeze({})
/** A header must move this far, in px, before a press becomes a reorder drag. */
const DRAG_THRESHOLD = 4
/** Above this row count, a full cell column gets a dev-mode warning (ADR 0002 cost). */
const FULL_CELL_ROW_LIMIT = 100_000

/**
 * One leaf column in a row. The list has all columns in their order, so a change of the column
 * range never moves a cell element: it only adds or removes cells (focus stays on the cell).
 */
interface ColumnSlot {
  key: string
  column: GridColumn
  /** False for a center column outside the range: it has no element. */
  rendered: boolean
  /** A spacer before the cell, for the center columns before it that are not rendered. */
  gap: SafeString | null
  /** The 1-based `aria-colindex`. */
  aria: number
  pin: PinSide
  size: number
  style: SafeString
  component: ComponentLike<LatticeCellSignature> | null
  /** The template form: the column has a `<:cell>` block (`meta.lattice.cellBlock`). */
  block: boolean
  full: boolean
  /** The template form: the column has a `<:header>` block. */
  headerBlock: boolean
  /** The template form: the column has a `<:headerEnd>` block. */
  headerEndBlock: boolean
  /** The header slot component (`meta.lattice.header`). */
  headerSlot: ComponentLike<LatticeHeaderSignature> | null
  /** The component in place of the header label text (`meta.lattice.headerLabel`). */
  headerLabel: ComponentLike<LatticeHeaderLabelSignature> | null
  /** The row number column: the cell shows the display position. */
  rowNumber: boolean
  /** The cell has a row drag handle. */
  rowDrag: boolean
  /** `meta.lattice.cellDescription` and `cellInvalid`. */
  describe: LatticeColumnMeta['cellDescription'] | null
  invalid: LatticeColumnMeta['cellInvalid'] | null
}

/** The cells of a row and the spacer after the center range when no column is end-pinned. */
interface RowLayout {
  slots: ColumnSlot[]
  tail: SafeString | null
}

/** A header cell in a group row. */
interface GroupSlot {
  key: string
  header: GridHeader
  label: string
  aria: number
  colSpan: number
  pin: PinSide
  style: SafeString
}

/** A data row in a slot or in the held layer. */
interface RowView {
  row: GridRow
  id: string
  /** The 0-based index in the row model. */
  index: number
  /** True for the active row: it stays rendered also outside the range. */
  held: boolean
  style: SafeString
  /** The 1-based `aria-level` in a treegrid. */
  level: number | undefined
  group: GridGroupInfo | undefined
  /** `aria-expanded`: a group row or a tree row with sub rows. */
  expanded: 'true' | 'false' | undefined
  /** True for a tree row with sub rows: its first cell has a toggle before the value. */
  treeToggle: boolean
  /** True for an open group or tree row: it sticks under the header while its rows scroll. */
  sticky: boolean
  /** A pinned row (the engine row pinning): it stays at the top or the bottom of the view. */
  pinned: 'top' | 'bottom' | undefined
  /** True for a full-width row (`@isFullWidthRow`): one cell across all columns. */
  fullWidth: boolean
}

/** The detail row of a master row (`@detailRow`): one cell across all columns. */
interface DetailView {
  row: undefined
  master: GridRow
  id: string
  index: number
  held: boolean
  style: SafeString
}

/** A row that is not loaded: skeleton cells, `aria-busy`, or `data-failed`. */
interface SkeletonView {
  row: undefined
  id: string
  index: number
  held: boolean
  failed: boolean
  style: SafeString
  level: number | undefined
}

type AnyView = RowView | SkeletonView | DetailView

const asRowView = (view: AnyView): RowView | undefined => (view.row ? view : undefined)

const asDetail = (view: AnyView): DetailView | undefined =>
  !view.row && 'master' in view ? view : undefined

const asSkeleton = (view: AnyView): SkeletonView | undefined =>
  view.row || 'master' in view ? undefined : view

/** The mounted grids by their `.lt-grid` element: a row drop finds the grid under the pointer. */
const GRIDS = new WeakMap<Element, LatticeGrid>()

const NO_DETAILS: ReadonlyMap<number, GridRow> = new Map()

const expandedOf = (expanded: boolean | undefined) =>
  expanded === undefined ? undefined : expanded ? 'true' : 'false'

const rowNumberOf = (index: number) => index + 1

const isOpen = (expanded: string | undefined) => expanded === 'true'

const px = (n: number) => `${n}px`
const sizeOf = (column: GridColumn) => column.getSize?.() ?? DEFAULT_COLUMN_SIZE
/** The limits of a user resize: `minSize` and `maxSize` of the column, in the limits of the grid. */
const minSizeOf = (column: GridColumn) => column.columnDef.minSize ?? MIN_COLUMN_SIZE
const maxSizeOf = (column: GridColumn) =>
  Math.min(column.columnDef.maxSize ?? MAX_COLUMN_SIZE, MAX_COLUMN_SIZE)
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)
const textOf = (value: unknown) => (is.string(value) ? value : null)

/** The header text: the string `header` of the column def, or its result, or the column ID. */
function headerLabel(header: GridHeader): string {
  const def = header.column.columnDef.header
  if (is.function(def)) {
    const result: unknown = Reflect.apply(def, undefined, [header.getContext()])
    return textOf(result) ?? header.column.id
  }
  return textOf(def) ?? header.column.id
}

const columnStyle = (size: number, pin: PinSide, inset: number, align?: string) =>
  htmlSafe(
    `inline-size: ${px(size)}` +
      (pin ? `; inset-inline-${pin}: ${px(inset)}` : '') +
      (align ? `; text-align: ${align}` : ''),
  )

const sortOf = (column: GridColumn) => {
  if (!column.getCanSort?.()) return undefined
  const sorted = column.getIsSorted?.()
  return sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none'
}

const cellOf = (row: GridRow, column: GridColumn): GridCell => {
  const cell = row.getAllCellsByColumnId()[column.id]
  if (!cell) throw new Error(`LatticeGrid: row ${row.id} has no cell for column ${column.id}`)
  return cell
}

/** A one-item list, so `{{#each}}` keys a full cell by its row ID. */
const keyed = (id: string) => [id]

const cellText = (row: GridRow, column: GridColumn, locale?: string) =>
  formatValue(column, row.getValue(column.id), locale)

const formatValue = (column: GridColumn, value: unknown, locale?: string) => {
  const meta = column.columnDef.meta
  if (meta?.lattice?.format) return meta.lattice.format(value)
  // A column type of `@ember-lattice/column-types` shows its value in the locale.
  if (meta?.columnType) return meta.columnType.format(value, locale)
  // A value that is not a primitive needs a `format` to show as text. NaN shows as no text.
  if (is.string(value)) return value
  if (is.number(value) || is.boolean(value) || is.bigint(value)) return String(value)
  return ''
}

/** The first cell of the total row shows the `grid.totalRow` text when its column has no total. */
const totalText = (row: GridRow, slot: ColumnSlot, l: LatticeLocale) => {
  const text = cellText(row, slot.column, l.locale)
  return text === '' && slot.aria === 1 ? l.t('grid.totalRow') : text
}

const selectedOf = (row: GridRow) => {
  if (!row.getIsSelected) return undefined
  return row.getIsSelected() ? 'true' : 'false'
}

const isPinned = (pin: PinSide) => (pin ? pin : undefined)

/**
 * The width of the view before the grid measures its scroller: the window. With no width, the
 * first render had no center columns, and the next render came a frame later. The row
 * virtualizer does not get it: more rows in the first render made the first render 50% slower
 * in the bench.
 */
const viewRect = () => ({ width: globalThis.innerWidth ?? 0, height: globalThis.innerHeight ?? 0 })

/** The options of the column virtualizer: the center column sizes and the pinned widths. */
const colOptions = (
  sizes: ReadonlyArray<number>,
  startWidth: number,
  endWidth: number,
  rtl: boolean,
) => ({
  horizontal: true,
  count: sizes.length,
  estimateSize: (i: number) => sizes[i] ?? DEFAULT_COLUMN_SIZE,
  overscan: 1,
  paddingStart: startWidth,
  paddingEnd: endWidth,
  scrollPaddingStart: startWidth,
  scrollPaddingEnd: endWidth,
  isRtl: rtl,
})

const or = (a: unknown, b: unknown) => Boolean(a) || Boolean(b)
const NO_CELLS: ReadonlyArray<BlockCell> = []
/** The options of a table whose rows come from a `@rowModel`: the server does the work. */
const MANUAL_OPTIONS = {
  manualSorting: true,
  manualFiltering: true,
  manualGrouping: true,
  manualPagination: true,
}
/** The data of an owned table with no `@data` (a `@rowModel` function): one array, so the memos hold. */
const NO_DATA: ReadonlyArray<unknown> = Object.freeze([])
/** The template form: the column has an `<:editor>` block. */
const editorBlockOf = (column: GridColumn) => column.columnDef.meta?.lattice?.editorBlock === true

/** A full cell is keyed by row ID (ADR 0002): a new component for each new row. */
const isFull = (column: GridColumn) => {
  const lattice = column.columnDef.meta?.lattice
  const custom = lattice?.cell !== undefined || lattice?.cellBlock === true
  return custom && lattice?.cellKind !== 'cheap'
}

/** The fields of a center column outside the range. */
const HIDDEN = {
  rendered: false,
  gap: null,
  pin: false,
  style: htmlSafe(''),
  component: null,
  block: false,
  full: false,
  headerBlock: false,
  headerEndBlock: false,
  headerSlot: null,
  headerLabel: null,
  rowNumber: false,
  rowDrag: false,
  describe: null,
  invalid: null,
} as const

/** The elements that a header slot or a floating filter can focus. */
const FOCUSABLE = 'button, input, select, textarea, [tabindex]'

/** The parts of a header cell that hold controls: the label component and the header slot. */
const WIDGETS = '.lt-header-label, .lt-header-slot'
const WIDGET_CONTROL =
  ':is(.lt-header-label, .lt-header-slot) :is(button, input, select, textarea, [tabindex])'

/** A cell of a row: a data cell, a row header (row numbers) or a column header. */
const CELL = '[role="gridcell"], [role="rowheader"], [role="columnheader"]'

/** A visually hidden live region: it stays in the accessibility tree. */
const LIVE_STYLE = htmlSafe(
  'position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap',
)
/** With a side bar, the root puts the grid and the side bar in one line. */
const SPLIT_STYLE = htmlSafe('display: flex; align-items: stretch')

/**
 * The assignment of rows to slots. A row keeps its slot while it is wanted. A new row takes a
 * free slot. This is a cache of the last render, not tracked state.
 */
class SlotPool {
  private _size = 0
  private _assigned = new Map<number, number>()

  /** The row index in each slot, or null for an empty slot. */
  assign(indexes: ReadonlyArray<number>): Array<number | null> {
    // shortcut: the pool only grows; a smaller range leaves empty slots, not fewer elements.
    this._size = Math.max(this._size, indexes.length)
    const next = new Map<number, number>()
    const used = new Set<number>()
    for (const index of indexes) {
      const slot = this._assigned.get(index)
      if (slot !== undefined) {
        next.set(index, slot)
        used.add(slot)
      }
    }
    let free = 0
    for (const index of indexes) {
      if (next.has(index)) continue
      while (used.has(free)) free++
      next.set(index, free)
      used.add(free)
    }
    this._assigned = next
    const slots: Array<number | null> = Array.from({ length: this._size }, () => null)
    for (const [index, slot] of next) slots[slot] = index
    return slots
  }
}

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
      {{#each @grid.layout.slots key='key' as |slot|}}
        {{#if slot.rendered}}
          {{#if slot.gap}}
            <div class='lt-spacer' aria-hidden='true' style={{slot.gap}}></div>
          {{/if}}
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
        {{/if}}
      {{/each}}
      {{#if @grid.layout.tail}}
        <div class='lt-spacer' aria-hidden='true' style={{@grid.layout.tail}}></div>
      {{/if}}
    </div>
  </template>
}

export default class LatticeGrid<T = unknown>
  extends Component<LatticeGridSignature<T>>
  implements GridStateTarget, AlignedGrid
{
  /** A new `GridStateHost` for `persistGridState` and `@stateHost` (ADR 0011). */
  static stateHost = () => new GridStateHandle()

  /** A new `GridAlignment`: give it to `@aligned` of each grid to align (contract section 11). */
  static alignment = () => new GridAlignment()

  cellState = new CellStateStore()
  scale = new ScaledScroll({ totalSize: 0, viewportSize: 0 })

  /** The active cell, as `aria-rowindex` and `aria-colindex`. Null: the first data cell. */
  @tracked private _activeCell: CellPosition | null = null
  /** The text direction of the grid, read after it renders. Undefined before that. */
  @tracked dir: 'ltr' | 'rtl' | undefined = undefined

  /** The locale text and the locale of this grid (ADR 0024): `@localeText`, then the owner. */
  @cached get l(): LatticeLocale {
    return latticeLocale(getOwner(this), this.args.localeText, this.args.locale)
  }

  get rtl() {
    return this.dir === 'rtl'
  }

  private get _active() {
    return this._activeCell
  }

  private set _active(position: CellPosition | null) {
    this._activeCell = position
    this.args.stateHost?.notify()
  }

  private pool = new SlotPool()
  private _element: HTMLElement | null = null
  private _scroller: HTMLElement | null = null
  private _suppressClick = false

  /**
   * The grid for its row components. The row type `T` is for Glint at the call site of the grid;
   * the rows of the grid do not read it.
   */
  get rowHost(): LatticeGrid {
    return this as unknown as LatticeGrid
  }

  /** What the chrome blocks get: the table and the grid root. */
  @cached get chromeApi(): GridChromeApi {
    return {
      table: this.engineTable,
      root: () => this._element?.closest('.lt-grid-root') ?? null,
    }
  }

  /**
   * The table for the chrome blocks and the state handle. `@table` is a table from
   * `constructTable`, and the grid makes its own table with `constructTable`.
   */
  get engineTable(): GridEngineTable {
    return this.table as GridEngineTable
  }

  // The template form: the declarations of the block, and the table that the grid owns.
  registry = new ColumnRegistry<Declaration>()
  private ownedTable = new Once<GridTable>()

  /**
   * The table: `@table`, or with `@data`, the table that the grid makes from its declarations. The
   * grid makes it at the first read, after its declarations block (ADR 0028).
   */
  get table(): GridTable {
    const own = this.args.table
    if (own) {
      assert('LatticeGrid: give @table or @data, not both', this.args.data === undefined)
      return own
    }
    assert(
      'LatticeGrid: give @table, @data, or a @rowModel function',
      this.args.data !== undefined || is.function(this.args.rowModel),
    )
    return this.ownedTable.get(() => this.makeTable())
  }

  /**
   * The row model: `@rowModel`, or the model that the `@rowModel` function makes from the table.
   * The grid calls the function again only when it changes.
   */
  get rowModel(): GridRowModel | undefined {
    const model = this.args.rowModel
    if (!is.function(model)) return model
    return this.builtModel.get(model, () => model(this.table))
  }
  // The grid owns a model that it made, so it disconnects it. The getter runs in a render, so the
  // disconnect runs after the render.
  private builtModel = new ForRef<(table: GridTable) => GridRowModel, GridRowModel>(model =>
    queueMicrotask(() => model.disconnect?.()),
  )

  /**
   * The columns of the table that the grid owns: the declarations, then the columns that the row
   * model adds (the pivot columns of the server row model).
   */
  @cached get ownedColumns(): ReadonlyArray<object> {
    const added = this.rowModel?.addedColumns ?? []
    return added.length === 0 ? this.declaredColumns : [...this.declaredColumns, ...added]
  }

  /**
   * The column defs of the template form: the declarations, in template order, or with no
   * declarations, one column for each key of the first rows. The array is the same while the
   * declarations do not change, so the memos of the table hold.
   */
  @cached get declaredColumns(): ReadonlyArray<object> {
    if (this.registry.items.length === 0) return this.autoColumns
    const args = declaredArgs(this.registry)
    const ids = duplicateIds(args)
    assert(`LatticeGrid: two columns have the ID "${ids.join('", "')}"`, ids.length === 0)
    this.warnMissingFeatures(args)
    return declaredColumns(this.registry)
  }

  private warnedFeatures = new Set<string>()

  /**
   * In development, one warning for each column arg whose engine feature the grid does not have.
   * The engine ignores the option then. `warn` is a no-op in production builds.
   */
  private warnMissingFeatures(args: ReadonlyArray<LatticeColumnArgs>) {
    const features = Object.keys({ ...DEFAULT_GRID_FEATURES, ...this.args.features })
    for (const { id, arg, feature } of missingFeatures(args, features)) {
      const key = `${id}\u0000${arg}`
      if (this.warnedFeatures.has(key)) continue
      this.warnedFeatures.add(key)
      warn(
        `LatticeGrid: the column "${id}" has @${arg}, and the grid has no ${feature}. ` +
          `Add ${feature} to @features, or the grid ignores @${arg}.`,
        false,
        { id: 'ember-lattice.missing-feature' },
      )
    }
  }

  /** The auto columns change only when the keys of the first rows change. */
  @cached private get autoColumns(): ReadonlyArray<object> {
    const columns = autoColumns(this.args.data ?? NO_DATA)
    return this.autoMemo.get(columns.map(column => column.id).join('\u0000'), columns)
  }
  private autoMemo = new SameForKey<ReadonlyArray<object>>()

  private makeTable(): GridTable {
    return makeOwnedTable({
      data: () => this.args.data ?? NO_DATA,
      columns: () => this.ownedColumns,
      state: () => this.args.state,
      features: this.args.features,
      // With a row model, the server sorts, filters, groups and pages the rows.
      options: { ...(this.args.rowModel && MANUAL_OPTIONS), ...this.args.tableOptions },
      initialState: { ...initialStateOf(declaredArgs(this.registry)), ...this.args.initialState },
      getRowId: this.args.getRowId as ((data: never, index: number) => string) | undefined,
      onStateChange: () => this.args.onStateChange,
    })
  }

  // The cells of the `<:cell>` blocks (ADR 0028, ADR 0029). Each cell of a block column renders
  // the anchor element of its slot, and the declaration of the column renders its block into the
  // anchor with `in-element`. So a cell costs one block, not one render of all the declarations.
  // The anchor stays with the slot, so a scroll adds no element to style. The key of the block
  // decides when it renders again: a full cell keys it by the row ID in the slot, as a full cell
  // component is keyed; a cheap cell keys it by the slot, so its block stays.
  private anchors = new Anchors()

  private anchorKey(slot: number, cell: ColumnSlot) {
    return `${slot}\u0000${cell.key}`
  }

  private blockKey(view: RowView, slot: number, cell: ColumnSlot) {
    return cell.full
      ? `r\u0000${slot}\u0000${view.id}\u0000${cell.key}`
      : `s\u0000${slot}\u0000${cell.key}`
  }

  /** The anchor of a block cell, in the cell element: one for each slot and column. */
  anchorFor = (slot: number, cell: ColumnSlot) => this.anchors.get(this.anchorKey(slot, cell))

  /** The block cells of the rendered rows, by column ID. */
  @cached get blockCells(): ReadonlyMap<string, BlockCell[]> {
    const columns = this.layout.slots.filter(cell => cell.rendered && cell.block)
    const cells = new Map<string, BlockCell[]>()
    const keys = new Set<string>()
    this.slots.forEach((view, slot) => {
      const row = view ? asRowView(view) : undefined
      if (!row || row.fullWidth) return
      for (const cell of columns) {
        const anchorKey = this.anchorKey(slot, cell)
        const anchor = this.anchors.get(anchorKey)
        keys.add(anchorKey)
        const list = cells.get(cell.key) ?? []
        list.push({
          key: this.blockKey(row, slot, cell),
          anchor,
          row: row.row,
          column: cell.column,
        })
        cells.set(cell.key, list)
      }
    })
    // Only the anchors of rendered cells stay: the others go with their block content.
    this.anchors.keep(keys)
    return cells
  }

  get hasBlockCells() {
    return this.layout.slots.some(cell => cell.block)
  }

  blockCellsOf = (id: string): ReadonlyArray<BlockCell> => this.blockCells.get(id) ?? NO_CELLS

  cellFor = (row: GridRow, column: GridColumn) => cellOf(row, column)

  // The virtualizers read the columns and the rows, so the grid makes them at the first read
  // in the render: after the declarations block of the template form.
  private lazyRowState = new Once<VirtualizerState>()
  private lazyColState = new Once<VirtualizerState>()

  get rowState(): VirtualizerState {
    return this.lazyRowState.get(
      () =>
        new VirtualizerState({
          count: this.rowCount,
          estimateSize: () => this.rowHeight,
          overscan: this.args.overscan ?? DEFAULT_OVERSCAN,
          paddingStart: this.headerHeight,
          scrollPaddingStart: this.headerHeight,
          scrollScale: this.scale,
        }),
    )
  }

  get colState(): VirtualizerState {
    return this.lazyColState.get(
      () =>
        new VirtualizerState({
          ...colOptions(
            this.columns.centerSizes,
            this.columns.startWidth,
            this.columns.endWidth,
            false,
          ),
          initialRect: viewRect(),
        }),
    )
  }

  /** The computed `--lt-row-height`, for the density presets when `@rowHeight` is not given. */
  @tracked private _cssRowHeight: number | null = null

  get rowHeight() {
    const height = this.args.rowHeight
    return is.number(height) ? height : (this._cssRowHeight ?? DEFAULT_ROW_HEIGHT)
  }

  private readRowHeight(grid: HTMLElement) {
    if (is.number(this.args.rowHeight)) return
    const value = parseFloat(getComputedStyle(grid).getPropertyValue('--lt-row-height'))
    const next = Number.isFinite(value) && value > 0 ? value : null
    if (next !== this._cssRowHeight) this._cssRowHeight = next
  }

  @cached get rows(): ReadonlyArray<GridRow> {
    if (this.rowModel) return []
    const { top, center, bottom } = this.pinnedRows
    // shortcut: the external filter runs on the rows of the row model, after the engine groups
    // them, so group rows keep their counts; a core filter step would filter before the groups.
    const pass = this.args.externalFilter
    const rows = pass ? center().filter(row => pass(row)) : center()
    return top.length + bottom.length > 0 ? [...top, ...rows, ...bottom] : rows
  }

  /** The pinned rows of the engine row pinning, and a function for the other rows. */
  @cached get pinnedRows() {
    const table = this.table
    const none: ReadonlyArray<GridRow> = []
    const top = this.rowModel ? none : (table.getTopRows?.() ?? none)
    const bottom = this.rowModel ? none : (table.getBottomRows?.() ?? none)
    const center = () =>
      top.length + bottom.length > 0 && table.getCenterRows
        ? table.getCenterRows()
        : table.getRowModel().rows
    return { top, bottom, center }
  }

  /** The heights of the pinned top rows and bottom rows. */
  get pinnedTopHeight() {
    return this.rowsHeight(0, this.pinnedRows.top.length)
  }

  get pinnedBottomHeight() {
    return this.rowsHeight(this.rowCount - this.pinnedRows.bottom.length, this.rowCount)
  }

  /** True when rows float: sticky group rows or pinned rows read the view offsets from CSS. */
  get floats() {
    return this.clientTree || this.pinnedTopHeight + this.pinnedBottomHeight > 0
  }

  /**
   * The view top and the view bottom, in body px, as CSS variables on the scroller. The floating
   * rows read them, so a scroll moves them with no render (ADR 0018).
   */
  private writeViewVars(scroller: HTMLElement) {
    if (!this.floats) return
    const bottom =
      scroller.scrollTop + scroller.clientHeight - this.headerHeight - this.footerHeight
    scroller.style.setProperty('--lt-view-top', px(scroller.scrollTop))
    scroller.style.setProperty('--lt-view-bottom', px(bottom))
  }

  /** The number of body rows: the rows of the row model, or of the table, and detail rows. */
  get rowCount(): number {
    return this.rowModel?.displayCount ?? this.display.rows.length
  }

  /** The row at a 0-based index, or undefined when it is not loaded (or a detail row). */
  rowAt(index: number): GridRow | undefined {
    const model = this.rowModel
    return model ? model.rowAt(index) : this.display.rows[index]
  }

  // Row sizes -----------------------------------------------------------------------------------

  /** The row in a resize drag and its height: the grid shows it before the app has it. */
  @tracked private _rowDraft: { id: string; size: number } | null = null

  /** The fixed heights of rows by row ID: `@rowSizes`, and the row in a resize drag. */
  @cached get rowSizes(): Readonly<Record<string, number>> {
    const sizes = this.args.rowSizes ?? NO_SIZES
    const draft = this._rowDraft
    return draft ? { ...sizes, [draft.id]: draft.size } : sizes
  }

  /** True when some rows have their own height. Without it, each row has `rowHeight`. */
  @cached get sized() {
    return Object.keys(this.rowSizes).length > 0
  }

  /** The height of the row at an index. */
  heightAt = (index: number): number => {
    if (!this.sized) return this.rowHeight
    const row = this.rowAt(index)
    return (row && this.rowSizes[this.rowIdOf(row)]) ?? this.rowHeight
  }

  /** The height of the rows from `from` up to `to` (not included). */
  private rowsHeight(from: number, to: number) {
    if (!this.sized) return Math.max(to - from, 0) * this.rowHeight
    // shortcut: a sum over the range; the callers give short ranges (pinned rows, spans, groups).
    let height = 0
    for (let i = from; i < to; i++) height += this.heightAt(i)
    return height
  }

  // Row drag (ADR 0018) -------------------------------------------------------------------------

  /** Moves a row in this grid: the app moves it in its data. The live region says the move. */
  private moveRow(row: GridRow, fromIndex: number, toIndex: number) {
    const onMove = this.args.onRowMove
    if (!onMove || toIndex === fromIndex || toIndex < 0 || toIndex >= this.rowCount) return false
    onMove({ row, fromIndex, toIndex })
    this.liveMessage = this.l.t('grid.rowMoved', { from: fromIndex + 1, to: toIndex + 1 })
    return true
  }

  /** Alt+ArrowUp and Alt+ArrowDown move the row of the active cell, and the active cell. */
  private moveKey(event: KeyboardEvent, position: CellPosition) {
    if (!event.altKey || !this.args.onRowMove) return false
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    const index = position.row - this.headerRowCount - 1
    const row = this.rowAt(index)
    if (step === 0 || !row) return false
    event.preventDefault()
    if (this.moveRow(row, index, index + step))
      this.activate({ ...position, row: position.row + step })
    return true
  }

  /** A press on a drag handle: the drop row is under the pointer, in this grid or in another. */
  onRowDragStart = (row: GridRow, fromIndex: number, event: PointerEvent) => {
    if (event.button !== 0) return
    // No range selection and no text selection from the handle.
    event.preventDefault()
    event.stopPropagation()
    const doc = this._element?.ownerDocument ?? document
    this._element?.setAttribute('data-row-dragging', '')
    const end = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      doc.removeEventListener('pointerup', end)
      doc.removeEventListener('pointercancel', end)
      this._element?.removeAttribute('data-row-dragging')
      if (e.type === 'pointercancel') return
      const target = doc.elementFromPoint(e.clientX, e.clientY)?.closest('.lt-body .lt-row')
      const grid = target?.closest('.lt-grid')
      const owner = grid ? GRIDS.get(grid) : undefined
      if (!target || !owner) return
      const toIndex = Number(target.getAttribute('aria-rowindex')) - owner.headerRowCount - 1
      if (owner === this) this.moveRow(row, fromIndex, toIndex)
      else owner.args.onRowDrop?.({ row, source: this.args.label, toIndex })
    }
    doc.addEventListener('pointerup', end)
    doc.addEventListener('pointercancel', end)
  }

  // Cell spanning (ADR 0018) ------------------------------------------------------------------

  /** True when the table has the engine cell spanning feature (client rows only). */
  get spanning() {
    return !this.rowModel && this.table.getCellSpanIndex !== undefined
  }

  /**
   * The span of a cell, or undefined for a cell of one row and one column. A cell that a cell
   * above covers leaves a spacer of the width of its column span; a cell that a cell before it covers leaves
   * nothing, because the spanning cell is as wide as all its columns.
   */
  spanOf = (row: GridRow, slot: ColumnSlot) => {
    if (!this.spanning) return undefined
    const cell = row.getAllCellsByColumnId()[slot.column.id]
    const rowSpan = cell?.getRowSpan?.() ?? 1
    const colSpan = cell?.getColSpan?.() ?? 1
    if (rowSpan === 1 && colSpan === 1) return undefined
    if (colSpan === 0) return { covered: true, spacer: null }
    // shortcut: a column span assumes its columns are side by side (not split by pinning or by the column range).
    const width = this.columns.all
      .slice(slot.aria - 1, slot.aria - 1 + colSpan)
      .reduce((n, c) => n + sizeOf(c), 0)
    // A cell under a merge of many columns leaves a spacer as wide as the merge.
    if (rowSpan === 0) return { covered: true, spacer: htmlSafe(`inline-size: ${px(width)}`) }
    const index = this.sized ? (this.clientIndexes.get(row.id) ?? -1) : -1
    const spanHeight =
      index < 0 ? rowSpan * this.rowHeight : this.rowsHeight(index, index + rowSpan)
    const height = rowSpan > 1 ? `; block-size: ${px(spanHeight)}; align-self: flex-start` : ''
    return {
      covered: false,
      spacer: null,
      rowSpan: rowSpan > 1 ? rowSpan : undefined,
      colSpan: colSpan > 1 ? colSpan : undefined,
      style: htmlSafe(`${String(slot.style)}; inline-size: ${px(width)}${height}`),
    }
  }

  /** The first row of each row span that covers a row: it stays rendered with its merged cell. */
  private spanAnchors(index: number | undefined): number[] {
    if (!this.spanning || index === undefined) return []
    const anchors: number[] = []
    for (const spans of Object.values(this.table.getCellSpanIndex?.().rowSpans ?? {})) {
      let at: number = index
      while (at > 0 && spans[at] === 0) at--
      if (at !== index) anchors.push(at)
    }
    return anchors
  }

  /** A row with a cell that spans rows paints over the rows under it. */
  private spansDown(row: GridRow) {
    if (!this.spanning) return false
    const cells = row.getAllCellsByColumnId()
    return Object.values(cells).some(cell => (cell.getRowSpan?.() ?? 1) > 1)
  }

  // Master/detail and full-width rows (ADR 0018) ----------------------------------------------

  /** The IDs of the master rows with an open detail row. */
  @tracked private _details: ReadonlySet<string> = new Set()

  hasDetail = (row: GridRow) =>
    this.args.detailRow !== undefined && (this.args.hasDetail?.(row) ?? true)

  isDetailOpen = (row: GridRow) => this._details.has(this.rowIdOf(row))

  toggleDetail = (row: GridRow) => {
    const next = new Set(this._details)
    const id = this.rowIdOf(row)
    if (!next.delete(id)) next.add(id)
    this._details = next
  }

  /** The client rows with a detail row after each open master row (a detail row is undefined). */
  @cached get display(): {
    rows: ReadonlyArray<GridRow | undefined>
    details: ReadonlyMap<number, GridRow>
  } {
    const rows = this.rows
    if (!this.args.detailRow || this._details.size === 0) return { rows, details: NO_DETAILS }
    // shortcut: a copy of the rows while a detail row is open; splice the detail rows in if 1M rows are slow.
    const out: Array<GridRow | undefined> = []
    const details = new Map<number, GridRow>()
    for (const row of rows) {
      out.push(row)
      if (this._details.has(this.rowIdOf(row))) {
        details.set(out.length, row)
        out.push(undefined)
      }
    }
    return { rows: out, details }
  }

  /** True for the index of a detail row: it has no cells of columns. */
  private isDetail(index: number) {
    return !this.rowModel && this.display.details.has(index)
  }

  get fullWidthComponent() {
    return this.args.fullWidthRow
  }

  get detailComponent() {
    return this.args.detailRow
  }

  /** A full-width cell spans the rows: it is as wide as all columns. */
  get fullWidthStyle() {
    return htmlSafe(`inline-size: ${px(this.totalWidth)}`)
  }

  /** The tab stop of a full-width cell: it is the active cell for any column of its row. */
  rowTabIndex = (ariaRow: number) => (this.activeCell.row === ariaRow ? 0 : -1)

  /** True when rows have measured heights: `@rowHeight="auto"`, or an open detail row. */
  get measured() {
    return this.args.rowHeight === 'auto' || this.display.details.size > 0
  }

  /** The key of a row for the measured sizes: its row ID, so a size stays with its row. */
  private keyAt = (index: number): string => {
    const master = this.display.details.get(index)
    if (master) return `detail:${this.rowIdOf(master)}`
    const row = this.rowAt(index)
    return row ? this.rowIdOf(row) : `index:${index}`
  }

  /** The virtual start of a row: measured, or the fixed row height. */
  private startOf(index: number) {
    if (!this.measured && !this.sized) return this.headerHeight + index * this.rowHeight
    return this.rowState.virtualizer.measurementsCache[index]?.start ?? this.headerHeight
  }

  /** Measures a row element (ResizeObserver, through the virtualizer), as `LatticeList` does. */
  measureRow = modifier((element: HTMLElement, [index, measured]: [number, boolean]) => {
    if (!measured) return
    const virtualizer = this.rowState.virtualizer
    // Before `syncRows` runs, the virtualizer can still have the old keys.
    const run = () => {
      if (element.isConnected && virtualizer.options.getItemKey(index) === this.keyAt(index)) {
        virtualizer.measureElement(element)
      }
    }
    queueMicrotask(run)
    return () => virtualizer.measureElement(null)
  })

  toggleGroup = (index: number) => {
    const model = this.rowModel
    if (model) model.toggleGroup?.(index)
    else this.rowAt(index)?.toggleExpanded?.()
  }

  /** True for a row that Enter opens and closes: a group row, or a tree row with sub rows. */
  private isToggleRow(index: number) {
    const model = this.rowModel
    if (model) return model.groupAt?.(index) !== undefined
    return this.rowAt(index)?.getCanExpand?.() ?? false
  }

  /** Client rows have levels when the table has the engine expanding feature (ADR 0018). */
  get clientTree() {
    return !this.rowModel && this.table.toggleAllRowsExpanded !== undefined
  }

  /** The group of a client group row: the label is the group value and the leaf row count. */
  private clientGroup(row: GridRow, level: number): GridGroupInfo | undefined {
    if (!row.getIsGrouped?.()) return undefined
    const column = this.columns.all.find(c => c.id === row.groupingColumnId)
    const value = column
      ? formatValue(column, row.groupingValue, this.l.locale)
      : textOf(row.groupingValue)
    const count = row.getLeafRows?.().length ?? 0
    return {
      level,
      expanded: row.getIsExpanded?.() ?? false,
      label: this.l.t('grid.groupLabel', { value: String(value), count }),
    }
  }

  @cached get headerGroups() {
    return this.table.getHeaderGroups()
  }

  /** The header rows: the group rows, the leaf header row and the floating filter row. */
  get headerRowCount() {
    return this.leafHeaderRow + (this.args.floatingFilter ? 1 : 0)
  }

  /** The `aria-rowindex` of the floating filter row, or 0 when there is none. */
  get floatingRow() {
    return this.args.floatingFilter ? this.leafHeaderRow + 1 : 0
  }

  get headerHeight() {
    return this.headerRowCount * this.rowHeight
  }

  @cached get columns() {
    const table = this.table
    const end = table.getEndVisibleLeafColumns?.() ?? []
    const allCenter =
      table.getCenterVisibleLeafColumns?.() ??
      table.getVisibleLeafColumns?.() ??
      table.getAllLeafColumns()
    // The row number column is pinned at the start, before the pinned columns (ADR 0018).
    const isNumber = (c: GridColumn) => c.columnDef.meta?.lattice?.rowNumber === true
    const start = [...allCenter.filter(isNumber), ...(table.getStartVisibleLeafColumns?.() ?? [])]
    const center = allCenter.some(isNumber) ? allCenter.filter(c => !isNumber(c)) : allCenter
    const width = (list: ReadonlyArray<GridColumn>) => list.reduce((n, c) => n + sizeOf(c), 0)
    const centerSizes = center.map(sizeOf)
    const centerStarts: number[] = []
    let at = 0
    for (const size of centerSizes) {
      centerStarts.push(at)
      at += size
    }
    return {
      start,
      center,
      end,
      all: [...start, ...center, ...end],
      centerSizes,
      centerStarts,
      startWidth: width(start),
      centerWidth: at,
      endWidth: width(end),
    }
  }

  get totalWidth() {
    const { startWidth, centerWidth, endWidth } = this.columns
    return startWidth + centerWidth + endWidth
  }

  get colCount() {
    return this.columns.all.length
  }

  /** The active cell, kept inside the grid when rows or columns go away. */
  get activeCell(): CellPosition {
    const firstData = this.headerRowCount + 1
    const lastRow = this.headerRowCount + this.rowCount
    const active = this._active ?? { row: Math.min(firstData, lastRow), col: 1 }
    return {
      row: clamp(active.row, this.leafHeaderRow, lastRow),
      col: clamp(active.col, 1, Math.max(this.colCount, 1)),
    }
  }

  /** The 0-based data row of the active cell, or -1 when it is a header cell. */
  get activeIndex() {
    return this.activeCell.row - this.headerRowCount - 1
  }

  tabIndexFor = (ariaRow: number, ariaCol: number) => {
    const active = this.activeCell
    return active.row === ariaRow && active.col === ariaCol ? 0 : -1
  }

  rowIdOf = (row: GridRow) => {
    // With `@data`, `@getRowId` is the table option: the table row ID is already its result.
    const id = this.args.data === undefined ? this.args.getRowId : undefined
    return (id as ((row: GridRow) => string) | undefined)?.(row) ?? row.id
  }

  valueFor = (row: GridRow, column: GridColumn) => {
    const pending = this.args.editing?.pendingValue(row.id, column.id)
    return pending ? pending.value : row.getValue(column.id)
  }

  /** The text of a cheap cell: a staged or saving value of `@editing` first. */
  textFor = (row: GridRow, column: GridColumn) => {
    const pending = this.args.editing?.pendingValue(row.id, column.id)
    const locale = this.l.locale
    return pending ? formatValue(column, pending.value, locale) : cellText(row, column, locale)
  }

  isDirty = (row: GridRow, column: GridColumn) =>
    this.args.editing?.isDirty(row.id, column.id) ?? false

  stateFor = (rowId: string, column: GridColumn) => this.cellState.for(rowId, column.id)

  findMatch = (row: GridRow, column: GridColumn) => this.args.find?.matchAt(row.id, column.id)

  get density() {
    return this.args.density ?? 'normal'
  }

  contains = (element: Element) => this._element?.contains(element) ?? false

  /** The cells of one row, in visual order: start-pinned, the center range, end-pinned. */
  @cached get layout(): RowLayout {
    const { start, center, end, centerSizes, centerStarts, centerWidth } = this.columns
    const slots: ColumnSlot[] = []
    const spacer = (size: number) => (size > 0 ? htmlSafe(`inline-size: ${px(size)}`) : null)
    const cell = (
      column: GridColumn,
      aria: number,
      pin: PinSide,
      inset: number,
      gap: SafeString | null = null,
    ): ColumnSlot => {
      const lattice = column.columnDef.meta?.lattice
      const component = lattice?.cell ?? null
      const size = sizeOf(column)
      return {
        key: column.id,
        column,
        rendered: true,
        gap,
        aria,
        pin,
        size,
        style: columnStyle(size, pin, inset, lattice?.align),
        component,
        block: lattice?.cellBlock === true,
        full: isFull(column),
        headerBlock: lattice?.headerBlock === true,
        headerEndBlock: lattice?.headerEndBlock === true,
        headerSlot: lattice?.header ?? null,
        headerLabel: lattice?.headerLabel ?? null,
        rowNumber: lattice?.rowNumber === true,
        rowDrag: lattice?.rowDrag === true,
        describe: lattice?.cellDescription ?? null,
        invalid: lattice?.cellInvalid ?? null,
      }
    }

    let inset = 0
    start.forEach((column, i) => {
      slots.push(cell(column, i + 1, 'start', inset))
      inset += sizeOf(column)
    })

    // The center range, and the active column, so the one tab stop stays in the DOM.
    const indexes = new Set(this.colState.virtualItems.map(item => item.index))
    // The edited column also stays, so the editor can follow its cell.
    for (const col of [this.activeCell.col, this._editPosition?.col ?? 0]) {
      const i = col - start.length - 1
      if (i >= 0 && i < center.length) indexes.add(i)
    }
    let at = 0
    center.forEach((column, i) => {
      const aria = start.length + i + 1
      if (!indexes.has(i)) {
        slots.push({ ...HIDDEN, key: column.id, column, aria, size: centerSizes[i] ?? 0 })
        return
      }
      const begin = centerStarts[i] ?? 0
      slots.push(cell(column, aria, false, 0, spacer(begin - at)))
      at = begin + (centerSizes[i] ?? 0)
    })
    let rest = spacer(centerWidth - at)

    let after = end.reduce((n, c) => n + sizeOf(c), 0)
    end.forEach((column, i) => {
      after -= sizeOf(column)
      slots.push(cell(column, start.length + center.length + i + 1, 'end', after, rest))
      rest = null
    })
    return { slots, tail: rest }
  }

  /** The leaf header cells, in the same layout as the rows. */
  @cached get leafHeaders(): Map<string, GridHeader> {
    const last = this.headerGroups[this.headerGroups.length - 1]
    return new Map((last?.headers ?? []).map(header => [header.column.id, header]))
  }

  /** The group header rows, above the leaf header row. They are not virtualized. */
  @cached get groupRows(): Array<{ key: string; aria: number; cells: GroupSlot[] }> {
    const all = this.columns.all
    return this.headerGroups.slice(0, -1).map((group, depth) => {
      let at = 0
      const cells: GroupSlot[] = []
      for (const header of group.headers) {
        const leaves = all.slice(at, at + header.colSpan)
        const first = leaves[0]
        const size = leaves.reduce((n, c) => n + sizeOf(c), 0)
        const pin = first?.getIsPinned?.() ?? false
        const inset = first && pin ? this.insetOf(first, pin) : 0
        cells.push({
          key: header.id,
          header,
          label: header.isPlaceholder ? '' : headerLabel(header),
          aria: at + 1,
          colSpan: header.colSpan,
          pin,
          style: columnStyle(size, pin, inset),
        })
        at += header.colSpan
      }
      return { key: group.id, aria: depth + 1, cells }
    })
  }

  /** The sticky inset of a pinned column: the sizes of the pinned columns nearer the edge. */
  private insetOf(column: GridColumn, pin: 'start' | 'end'): number {
    const list = pin === 'start' ? this.columns.start : this.columns.end
    const i = list.findIndex(c => c.id === column.id)
    const nearer = pin === 'start' ? list.slice(0, Math.max(i, 0)) : list.slice(i + 1)
    return nearer.reduce((n, c) => n + sizeOf(c), 0)
  }

  headerLabelFor = (column: GridColumn) => {
    const header = this.leafHeaders.get(column.id)
    return header ? headerLabel(header) : column.id
  }

  /** The `aria-rowindex` of the leaf header row: the last row of column headers. */
  get leafHeaderRow() {
    return Math.max(this.headerGroups.length, 1)
  }

  /** The size of the sizer element: the rows, scaled above the cap (ADR 0003). */
  get sizerStyle() {
    return htmlSafe(`block-size: ${px(this.bodyHeight)}; inline-size: ${px(this.totalWidth)}`)
  }

  get bodyHeight() {
    const height = sizerSize({ totalSize: this.rowState.totalSize, viewportSize: 0 })
    return Math.max(height - this.headerHeight, 0)
  }

  get bodyStyle() {
    return htmlSafe(`block-size: ${px(this.bodyHeight)}; inline-size: ${px(this.totalWidth)}`)
  }

  get rowWidthStyle() {
    return htmlSafe(`inline-size: ${px(this.totalWidth)}`)
  }

  private view(index: number, start: number, shift: number, held: boolean): AnyView | null {
    if (index >= this.rowCount) return null
    // The real position in the body: the virtual start, moved by the scaled shift (ADR 0003).
    const top = clamp(
      start + shift - this.headerHeight,
      0,
      Math.max(this.bodyHeight - this.heightAt(index), 0),
    )
    const height = this.heightAt(index)
    const measured = this.measured ? `; block-size: auto; min-block-size: ${px(height)}` : ''
    // A row with its own height sets the row height token, so its cells follow it.
    const own = height === this.rowHeight ? '' : `; --lt-row-height: ${px(height)}`
    let style = htmlSafe(
      `transform: translateY(${px(top)}); inline-size: ${px(this.totalWidth)}${measured}${own}`,
    )
    const master = this.display.details.get(index)
    if (master && !this.rowModel) {
      const id = `detail:${this.rowIdOf(master)}`
      return { row: undefined, master, id, index, held, style }
    }
    const model = this.rowModel
    const level = model?.tree ? model.levelAt?.(index) : undefined
    const row = this.rowAt(index)
    if (!row) {
      const failed = model?.failedAt?.(index) ?? false
      return { row: undefined, id: `loading-${index}`, index, held, failed, style, level }
    }
    if (model) {
      const group = model.groupAt?.(index)
      const expanded = expandedOf(group?.expanded)
      return {
        row,
        id: this.rowIdOf(row),
        index,
        held,
        style,
        level,
        group,
        expanded,
        treeToggle: false,
        sticky: false,
        pinned: undefined,
        fullWidth: this.args.isFullWidthRow?.(row) ?? false,
      }
    }
    const clientLevel = this.clientTree ? (row.depth ?? 0) + 1 : undefined
    const group = clientLevel === undefined ? undefined : this.clientGroup(row, clientLevel)
    const canExpand = clientLevel !== undefined && (row.getCanExpand?.() ?? false)
    const expanded = expandedOf(canExpand ? (row.getIsExpanded?.() ?? false) : undefined)
    const treeToggle = canExpand && !group
    const sticky = expanded === 'true'
    if (sticky && clientLevel !== undefined) style = this.stickyStyle(index, top, clientLevel)
    const pinned = this.pinnedAt(index)
    if (pinned) style = this.pinnedStyle(index, top, pinned)
    if (this.spansDown(row)) style = htmlSafe(`${String(style)}; z-index: 1`)
    return {
      row,
      id: this.rowIdOf(row),
      index,
      held,
      style,
      level: clientLevel,
      group,
      expanded,
      treeToggle,
      sticky,
      pinned,
      fullWidth: this.args.isFullWidthRow?.(row) ?? false,
    }
  }

  /**
   * An open group row sticks under the header, one row height lower for each level, while its
   * rows scroll. The last row of its group pushes it up. `--lt-view-top` is the scroll offset in
   * body px: a scroll listener sets it, so a scroll moves the row with no render (ADR 0018).
   */
  private stickyStyle(index: number, top: number, level: number) {
    const last = this.groupEnds.get(index) ?? index
    const end = top + this.rowsHeight(index, last)
    const offset = (level - 1) * this.rowHeight + this.pinnedTopHeight
    const stuck = `calc(var(--lt-view-top, 0px) + ${px(offset)})`
    const height = this.heightAt(index)
    const own = height === this.rowHeight ? '' : `; --lt-row-height: ${px(height)}`
    return htmlSafe(
      `transform: translateY(clamp(${px(top)}, ${stuck}, ${px(end)})); z-index: 1; ` +
        `inline-size: ${px(this.totalWidth)}${own}`,
    )
  }

  /**
   * The last row of the group of each client row: the row before the next row that is not deeper.
   * One pass over the rows when they change, so a scroll reads it with no scan (ADR 0018).
   */
  @cached private get groupEnds(): Map<number, number> {
    const ends = new Map<number, number>()
    const open: Array<{ index: number; depth: number }> = []
    const rows = this.display.rows
    const close = (index: number, depth: number) => {
      for (let top = open.at(-1); top && top.depth >= depth; top = open.at(-1)) {
        ends.set(top.index, index - 1)
        open.pop()
      }
    }
    rows.forEach((row, index) => {
      // A detail row ends all groups, as a row of depth -1.
      const depth = row ? (row.depth ?? 0) : -1
      close(index, depth)
      if (row) open.push({ index, depth })
    })
    close(rows.length, -Infinity)
    return ends
  }

  /** `top` or `bottom` for a pinned row: the first rows and the last rows of the list. */
  private pinnedAt(index: number): 'top' | 'bottom' | undefined {
    const { top, bottom } = this.pinnedRows
    if (index < top.length) return 'top'
    if (index >= this.rowCount - bottom.length) return 'bottom'
    return undefined
  }

  /** A pinned row floats at the top or the bottom of the view, as a sticky row does. */
  private pinnedStyle(index: number, top: number, pinned: 'top' | 'bottom') {
    const at =
      pinned === 'top'
        ? `max(${px(top)}, calc(var(--lt-view-top, 0px) + ${px(this.rowsHeight(0, index))}))`
        : `min(${px(top)}, calc(var(--lt-view-bottom, 0px) - ${px(this.rowsHeight(index, this.rowCount))}))`
    const height = this.heightAt(index)
    const own = height === this.rowHeight ? '' : `; --lt-row-height: ${px(height)}`
    return htmlSafe(
      `transform: translateY(${at}); z-index: 2; inline-size: ${px(this.totalWidth)}${own}`,
    )
  }

  /** The index of each client row by its row ID, to find the parent rows of a row. */
  @cached private get clientIndexes(): Map<string, number> {
    const map = new Map<string, number>()
    this.display.rows.forEach((row, i) => row && map.set(row.id, i))
    return map
  }

  /** The open parent rows of the rows in range: they stick at the top, so they stay rendered. */
  private parentsOf(indexes: Iterable<number>): number[] {
    if (!this.clientTree) return []
    const parents = new Set<number>()
    for (const index of indexes) {
      let parent = this.rowAt(index)?.getParentRow?.()
      while (parent) {
        const at = this.clientIndexes.get(parent.id)
        if (at === undefined || parents.has(at)) break
        parents.add(at)
        parent = parent.getParentRow?.()
      }
    }
    return [...parents]
  }

  /**
   * The row slots. A row keeps its slot while it is in range, so the slot element and its
   * cells stay. A row that comes into range takes a free slot. The active row keeps its slot
   * also when it leaves the range: this is the held row (ADR 0002), with its DOM focus.
   */
  @cached get slots(): Array<AnyView | null> {
    const items = this.rowState.virtualItems
    const shift = this.scale.shift
    const active = this.activeIndex
    const wanted = new Map<number, number>(items.map(item => [item.index, item.start]))
    // The active row and the edited row keep their slots outside the range (ADR 0002).
    const edited = this.editPosition ? this.editPosition.row - this.headerRowCount - 1 : -1
    const { top, bottom } = this.pinnedRows
    const pinned = [
      ...top.map((_, i) => i),
      ...bottom.map((_, i) => this.rowCount - bottom.length + i),
    ]
    const anchors = this.spanAnchors(items[0]?.index)
    for (const held of [active, edited, ...pinned, ...anchors, ...this.parentsOf(wanted.keys())]) {
      if (held >= 0 && !wanted.has(held)) wanted.set(held, this.startOf(held))
    }
    return this.pool
      .assign([...wanted.keys()])
      .map(index =>
        index === null
          ? null
          : this.view(index, wanted.get(index) ?? 0, shift, index === active || index === edited),
      )
  }

  // Modifiers -------------------------------------------------------------------------------

  setup = modifier((scroller: HTMLElement) => {
    this._scroller = scroller
    this._element = scroller.parentElement
    if (this._element) GRIDS.set(this._element, this.rowHost)
    const unbind = bindScaledInput(scroller, this.scale)
    const grid = scroller.parentElement
    const host = this.args.stateHost
    let detach: (() => void) | undefined
    // The modifier installs in the render transaction, and `syncRows` and `syncCols` already
    // read `rtl` and the row height. A tracked write must wait until the transaction ends.
    void waitForPromise(
      Promise.resolve().then(() => {
        if (this._scroller !== scroller) return
        // `.lt-grid` has the `dir` of `...attributes`; the root copies it for the overlay.
        const dir = grid && getComputedStyle(grid).direction === 'rtl' ? 'rtl' : 'ltr'
        if (dir !== this.dir) this.dir = dir
        if (grid) this.readRowHeight(grid)
        detach = host?.attach(this)
      }),
    )
    // Flex columns follow the width of the scroller, and the pinned bottom rows its height.
    const resize = new ResizeObserver(() => {
      this.scheduleFlex()
      this.writeViewVars(scroller)
    })
    resize.observe(scroller)
    const onScroll = () => {
      host?.notify()
      this.writeViewVars(scroller)
      if (this.args.aligned) this.scrolledAligned(scroller)
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    let observer: MutationObserver | null = null
    if (grid) {
      // A new density preset changes the row height.
      observer = new MutationObserver(() => this.readRowHeight(grid))
      observer.observe(grid, { attributes: true, attributeFilter: ['data-lt-density', 'class'] })
    }
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      resize.disconnect()
      detach?.()
      observer?.disconnect()
      unbind()
      this._scroller = null
      this._element = null
    }
  })

  /** Give the row virtualizer the current row count and sizes. It runs after render. */
  syncRows = modifier(
    (
      _el: HTMLElement,
      [count, rowHeight, overscan, headerHeight, footerHeight, pinTop, pinBottom, measured]: [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        boolean,
        unknown,
        unknown,
      ],
    ) => {
      // A detail row is estimated larger than a row: it is measured after it renders.
      const details = this.display.details
      this.rowState.setOptions({
        count,
        estimateSize: this.sized
          ? i => (details.has(i) ? rowHeight * 4 : this.heightAt(i))
          : i => (details.has(i) ? rowHeight * 4 : rowHeight),
        // A size stays with its row ID when rows move.
        ...((measured || this.sized) && { getItemKey: this.keyAt }),
        overscan,
        paddingStart: headerHeight,
        // The pinned top rows and the sticky header cover the start of the view.
        scrollPaddingStart: headerHeight + pinTop,
        // The sticky total row covers the end of the view: a scroll to a row keeps it above.
        scrollPaddingEnd: footerHeight + pinBottom,
        scrollScale: this.scale,
      })
      this.rowState.virtualizer.measure()
      this.warnFullCells(count)
      if (this._scroller) this.writeViewVars(this._scroller)
    },
  )

  /** Tell the row model the rows in view, and the query, after each render. */
  syncModel = modifier(
    (
      _el: HTMLElement,
      [model, start, end, query]: [GridRowModel | undefined, number, number, string | undefined],
    ) => {
      // The modifier tracks only the args it reads: read the query, so a new sort runs it again.
      void query
      model?.setRange(start, end)
    },
  )

  /** The first row in view and the row after the last, for `syncModel`. */
  get range(): [number, number] {
    const items = this.rowState.virtualItems
    const first = items[0]?.index ?? 0
    const last = items[items.length - 1]?.index ?? -1
    return [first, last + 1]
  }

  private _warned = false

  /**
   * In development, warn once when a full cell column is on a grid of more than 100,000 rows.
   * Each new row in view then makes new components, which is slow (ADR 0002). `warn` is a no-op
   * in production builds.
   */
  private warnFullCells(count: number) {
    if (this._warned || count <= FULL_CELL_ROW_LIMIT) return
    const full = this.columns.all.filter(isFull).map(column => column.id)
    if (full.length === 0) return
    this._warned = true
    warn(
      `LatticeGrid: the columns ${full.join(', ')} have full cell components on a grid of ` +
        `${count} rows. A full cell makes a new component for each row that scrolls into view. ` +
        `Use cellKind: 'cheap' for a cell with no local state.`,
      false,
      { id: 'ember-lattice.full-cells' },
    )
  }

  /**
   * Give the column virtualizer the center column sizes and the pinned widths. The table is an
   * argument only so that a new `@table` runs the modifier again.
   */
  syncCols = modifier(
    (
      _el: HTMLElement,
      [sizes, startWidth, endWidth, rtl]: [ReadonlyArray<number>, number, number, boolean, unknown],
    ) => {
      this.colState.setOptions({
        ...colOptions(sizes, startWidth, endWidth, rtl),
        initialRect: viewRect(),
      })
      this.colState.virtualizer.measure()
      // A new size, visibility or order of a column changes the free width of the flex columns.
      // A new table has the sizes of its column defs: it needs its own flex pass.
      this.scheduleFlex()
    },
  )

  // Focus and keys ----------------------------------------------------------------------------

  private positionOf(target: EventTarget | null): CellPosition | null {
    if (!(target instanceof Element)) return null
    const cell = target.closest(CELL)
    const row = cell?.closest('[role="row"]')
    // A cell of a nested grid (in a detail row) is not a cell of this grid.
    if (!cell || !row || cell.closest('.lt-grid') !== this._element) return null
    return {
      row: Number(row.getAttribute('aria-rowindex')),
      col: Number(cell.getAttribute('aria-colindex')),
    }
  }

  onFocusIn = (event: FocusEvent) => {
    const position = this.positionOf(event.target)
    if (!position || position.row < this.leafHeaderRow) return
    const active = this.activeCell
    if (active.row !== position.row || active.col !== position.col) this._active = position
    if (position.row > this.headerRowCount) {
      this.showTooltip(position)
      this.showNote(position)
    }
  }

  private cellElement(position: CellPosition): HTMLElement | null {
    // Only the rows of this grid: a detail row can hold a nested grid.
    const row = `:scope > .lt-scroller > .lt-sizer > * > .lt-row[aria-rowindex="${position.row}"]`
    return (
      this._element?.querySelector<HTMLElement>(`${row} > [aria-colindex="${position.col}"]`) ??
      this._element?.querySelector<HTMLElement>(`${row} > .lt-full-width-cell`) ??
      null
    )
  }

  private focusActive = () => {
    this.cellElement(this.activeCell)?.focus()
  }

  /** Make a cell the active cell, scroll it into view, and focus it after the render. */
  private activate(position: CellPosition, focus = true) {
    this._active = position
    const index = position.row - this.headerRowCount - 1
    if (index >= 0) this.rowState.virtualizer.scrollToIndex(index, { align: 'auto' })
    const centerIndex = position.col - this.columns.start.length - 1
    if (centerIndex >= 0 && centerIndex < this.columns.center.length) {
      this.colState.virtualizer.scrollToIndex(centerIndex, { align: 'auto' })
    }
    if (focus) void waitForPromise(renderSettled().then(this.focusActive))
  }

  private get pageRows() {
    const height = this._scroller?.clientHeight ?? 0
    return Math.max(Math.floor((height - this.headerHeight) / this.rowHeight), 1)
  }

  onKeyDown = (event: KeyboardEvent) => {
    this._keyMenu = false
    const position = this.positionOf(event.target)
    if (!position) return
    const target = event.target instanceof Element ? event.target : null
    const onCell = target?.matches(CELL) ?? false
    const isHeader = position.row <= this.headerRowCount
    const ctrl = event.ctrlKey || event.metaKey

    if (event.key === 'Escape' && this.tooltip) this.tooltip = null
    if (!onCell && event.key === 'Escape') {
      this.leaveWidget(event)
      return
    }
    if (onCell && !isHeader && this.menuKey(event)) {
      event.preventDefault()
      this.openContextMenu(position, true)
      return
    }
    if (onCell && isHeader && (event.key === 'F2' || position.row === this.floatingRow)) {
      // F2 (and Enter on a floating filter cell) moves the focus into the cell's control.
      if (event.key === 'F2' || event.key === 'Enter') {
        event.preventDefault()
        this.enterWidget(position)
        return
      }
    }
    if (onCell && !isHeader && this.moveKey(event, position)) return
    if (onCell && !isHeader && this.editKey(event, position)) return
    if (onCell && !isHeader && this.rangeKey(event)) return
    if (event.key === 'Enter' && onCell) {
      event.preventDefault()
      if (isHeader) this.toggleSort(position, event)
      else this.activateCell(position)
      return
    }
    if (event.key === ' ' && onCell && !isHeader) {
      const row = this.rowAt(position.row - this.headerRowCount - 1)
      if (row?.toggleSelected && row.getCanSelect?.() !== false) {
        event.preventDefault()
        row.toggleSelected(event.shiftKey ? true : !row.getIsSelected?.())
      }
      return
    }
    if (ctrl && event.key.toLowerCase() === 'a' && onCell) {
      const table = this.table
      if (table.toggleAllRowsSelected && this.multiSelect) {
        event.preventDefault()
        table.toggleAllRowsSelected(true)
      }
      return
    }
    if (!onCell) return
    const next = moveCell(event, this.activeCell, {
      firstRow: this.leafHeaderRow,
      lastRow: this.headerRowCount + this.rowCount,
      colCount: this.colCount,
      pageRows: this.pageRows,
      rtl: this.rtl,
    })
    if (!next) return
    event.preventDefault()
    this.activate(next)
    this.focusSelection(next)
  }

  /** Shift+F10 and the ContextMenu key (APG). */
  private menuKey(event: KeyboardEvent) {
    return (event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu'
  }

  /** F2 or Enter: focus the first control in a header slot or a floating filter cell. */
  private enterWidget(position: CellPosition) {
    const cell = this.cellElement(position)
    const inCell = position.row === this.floatingRow ? FOCUSABLE : WIDGET_CONTROL
    cell?.querySelector<HTMLElement>(inCell)?.focus()
  }

  /** Escape in a header slot or a floating filter: the focus goes back to its cell. */
  private leaveWidget(event: KeyboardEvent) {
    const target = event.target instanceof Element ? event.target : null
    if (event.defaultPrevented || !target?.closest(`${WIDGETS}, .lt-floating-cell`)) return
    // A menu or a dialog in the slot handles its own Escape.
    if (target.closest('[role="menu"], [role="dialog"]')) return
    const cell = target.closest<HTMLElement>(CELL)
    if (!cell) return
    event.preventDefault()
    cell.focus()
  }

  // Context menu ------------------------------------------------------------------------------

  /** The cell of the open context menu, for the `contextMenu` block. */
  @tracked contextTarget: GridContextTarget | null = null
  /** True after a key opened the menu: the `contextmenu` event of the same key is ignored. */
  private _keyMenu = false

  private openContextMenu(position: CellPosition, keyboard: boolean, x = 0, y = 0) {
    const row = this.rowAt(position.row - this.headerRowCount - 1)
    const column = this.columnAt(position.col)
    if (!row || !column) return false
    if (keyboard) {
      this._keyMenu = true
      const box = this.cellElement(position)?.getBoundingClientRect()
      x = box?.left ?? 0
      y = box?.bottom ?? 0
    } else if (!this.inSelection(position)) {
      // Outside the ranges, the cell of the menu is the selection. In a range, the range stays.
      this._active = position
      this.focusSelection(position)
    }
    const target = { row, column, x, y, keyboard }
    this.contextTarget = target
    this.args.onCellContextMenu?.(target)
    return true
  }

  /** A right click on a body cell. With no hook and no block, the browser menu opens. */
  /** True when the grid has a context menu: the `contextMenu` block or `@onCellContextMenu`. */
  private get _hasMenu() {
    return this._menuBlock || this.args.onCellContextMenu !== undefined
  }

  private _menuBlock = false

  /** The template tells the grid when it has a `contextMenu` block. */
  noteMenuBlock = modifier((_el: HTMLElement, [hasBlock]: [boolean]) => {
    this._menuBlock = hasBlock
  })

  onContextMenu = (hasMenu: boolean, event: MouseEvent) => {
    // Android sends `contextmenu` during a long press: the press timer must not open a second menu.
    this._stopPress?.()
    if (this._keyMenu) {
      this._keyMenu = false
      event.preventDefault()
      return
    }
    if (!hasMenu && !this.args.onCellContextMenu) return
    const position = this.positionOf(event.target)
    if (!position || position.row <= this.headerRowCount) return
    // The focus goes to the cell now, before the menu opens, as a press of a real pointer does.
    this.cellElement(position)?.focus()
    if (this.openContextMenu(position, false, event.clientX, event.clientY)) event.preventDefault()
  }

  closeMenu = () => {
    this.contextTarget = null
  }

  /** The selection as TSV, for a menu "Copy". With headers: the header labels come first. */
  copyText = (withHeaders = false) =>
    this.selection
      .map(range => {
        const rows = this.cellsOf(range).map(row => row.map(c => this.textFor(c.row, c.column)))
        if (!withHeaders) return toTsv(rows)
        const columns = this.columns.all.slice(range.minColumnIndex, range.maxColumnIndex + 1)
        return toTsv([columns.map(this.headerLabelFor), ...rows])
      })
      .join('\n')

  /** The indexes of `count` rows from a row, with no detail row, up to the last row. */
  private dataRowsFrom(index: number, count: number): number[] {
    const rows: number[] = []
    for (let i = index; i < this.rowCount && rows.length < count; i++) {
      if (!this.isDetail(i)) rows.push(i)
    }
    return rows
  }

  /** Pastes TSV at the start corner of the last range, through `@editing` (one undo step). */
  pasteText = async (text: string) => {
    const editing = this.args.editing
    const origin = this.selection[this.selection.length - 1]
    if (!editing || !origin) return
    const { minRowIndex: row, minColumnIndex: col } = origin
    // With `@rowModel`, a paste that reaches a row that is not loaded is refused as a whole.
    const rows = this.dataRowsFrom(row, tsvRowCount(text))
    if (rows.some(index => !this.rowAt(index))) {
      this.liveMessage = this.l.t('grid.pasteRefused')
      return
    }
    await editing.paste(text, (r, c) => this.cellRefAt(rows[r] ?? -1, col + c))
  }

  // Live region -------------------------------------------------------------------------------

  /** The last grid message (a sort, a refused paste), for the live region. */
  @tracked liveMessage = ''

  get countMessage() {
    const count = this.rowModel ? this.rowModel.rowCount : this.rowCount
    return count === null ? '' : this.l.plural('grid.rowCount', count)
  }

  private announceSort(column: GridColumn) {
    const label = this.headerLabelFor(column)
    const sorted = column.getIsSorted?.()
    const key = sorted === 'asc' ? 'grid.sortedAscending' : 'grid.sortedDescending'
    this.liveMessage = this.l.t(sorted ? key : 'grid.sortRemoved', { column: label })
  }

  // Scroll to a cell --------------------------------------------------------------------------

  /** The index of a row by its ID (with a row model: of a loaded row), or -1. */
  private indexOfRow(rowId: string) {
    // shortcut: a linear search of the rows (with a row model, only the loaded rows); index the IDs if this is slow.
    for (let i = 0; i < this.rowCount; i++) {
      const row = this.rowAt(i)
      if (row && this.rowIdOf(row) === rowId) return i
    }
    return -1
  }

  scrollToCell(rowId: string, columnId: string): boolean {
    const col = this.columns.all.findIndex(c => c.id === columnId)
    const index = col < 0 ? -1 : this.indexOfRow(rowId)
    if (index < 0) return false
    this.activate({ row: this.headerRowCount + index + 1, col: col + 1 }, false)
    return true
  }

  /** Opens the editor of a cell, as F2 does (`GridStateHandle.startEditing`). */
  startEditing(rowId: string, columnId: string): boolean {
    const editing = this.args.editing
    const col = this.columns.all.findIndex(c => c.id === columnId)
    const index = col < 0 ? -1 : this.indexOfRow(rowId)
    const cell = index < 0 ? undefined : this.cellRefAt(index, col)
    if (!editing || !cell || this.isToggleRow(index) || !editing.canEdit(cell)) return false
    this.startEdit({ row: this.headerRowCount + index + 1, col: col + 1 }, cell)
    return true
  }

  private columnAt(ariaCol: number): GridColumn | undefined {
    return this.columns.all[ariaCol - 1]
  }

  private activateCell(position: CellPosition) {
    const index = position.row - this.headerRowCount - 1
    if (this.isToggleRow(index)) {
      this.toggleGroup(index)
      return
    }
    const row = this.rowAt(index)
    const column = this.columnAt(position.col)
    if (row && column) this.args.onCellActivate?.({ row, column })
  }

  onDoubleClick = (event: MouseEvent) => {
    const position = this.positionOf(event.target)
    if (!position || position.row <= this.headerRowCount) return
    if (this.pointerEdit(event, position, 'doubleClick')) return
    // With the `singleClick` trigger, the first click of the double click opened the editor.
    if (!this.args.editing?.active) this.activateCell(position)
  }

  /** A click opens the editor of a column with the `singleClick` trigger. */
  onClick = (event: MouseEvent) => {
    const position = this.positionOf(event.target)
    if (position && position.row > this.headerRowCount)
      this.pointerEdit(event, position, 'singleClick')
  }

  /**
   * Opens the editor for a pointer action, when it is the trigger of the column. A click with a
   * modifier key (a range) or on a button or a link in the cell does not open it. A click on a
   * display input (the stars of a rating) opens it. True: the editor opens.
   */
  private pointerEdit(event: MouseEvent, position: CellPosition, trigger: GridEditTrigger) {
    const editing = this.args.editing
    if (!editing || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
    const target = event.target
    if (target instanceof Element && target.closest('button, a[href]')) {
      return false
    }
    // A group row toggles; it has no editor.
    const index = position.row - this.headerRowCount - 1
    if (this.isToggleRow(index)) return false
    const cell = this.cellRefAt(index, position.col - 1)
    if (!cell || !editing.canEdit(cell)) return false
    const own = cell.column.columnDef.meta?.lattice?.editTrigger
    if ((own ?? this.args.editTrigger ?? 'doubleClick') !== trigger) return false
    // The press on the cell saved the open edit first. A value that is not valid keeps it open.
    const saved = this._pressCommit ?? Promise.resolve(true)
    void waitForPromise(
      saved.then(ok => {
        if (ok && !editing.active && !editing.activeRow) this.startEdit(position, cell)
      }),
    )
    return true
  }

  get selectable() {
    return this.rowAt(0)?.toggleSelected !== undefined
  }

  get multiSelect() {
    return this.selectable && (this.rowAt(0)?.getCanMultiSelect?.() ?? false)
  }

  get multiselectable() {
    return this.multiSelect || this.cellSelectable
  }

  // Ranges (the engine cell selection) ------------------------------------------------------

  /** True when the table has the cell selection feature: ranges of cells. */
  get cellSelectable() {
    return this.table.getCellSelectionBounds !== undefined
  }

  /** Client rows use the engine ranges. With `@rowModel`, the grid owns one range. */
  get engineRanges() {
    return this.cellSelectable && !this.rowModel
  }

  /** The grid range with `@rowModel`: two corners as 0-based row and column indexes. */
  @tracked private _range: { anchor: [number, number]; focus: [number, number] } | null = null

  /**
   * The ranges of the engine, by the row indexes of the grid. The engine counts all its rows; the
   * grid can show fewer (an external filter, a page), more (detail rows) or in another order
   * (pinned rows).
   */
  private get engineSelection(): GridRange[] {
    const bounds = this.table.getCellSelectionBounds?.() ?? []
    if (bounds.length === 0) return []
    const order = engineRows(this.table)
    const { rows } = this.display
    if (!order || order === rows) return [...bounds]
    return bounds.flatMap(range => shownRanges(range, order, this.clientIndexes, rows))
  }

  /** The cell ranges, or the active cell as a range when there is no range. */
  @cached get selection(): GridRange[] {
    const ranges = this.engineRanges ? this.engineSelection : []
    if (ranges.length > 0) return ranges
    const own = this.rowModel ? this._range : null
    if (own) {
      const [r1, c1] = own.anchor
      const [r2, c2] = own.focus
      return [
        {
          minRowIndex: Math.min(r1, r2),
          maxRowIndex: Math.max(r1, r2),
          minColumnIndex: Math.min(c1, c2),
          maxColumnIndex: Math.max(c1, c2),
        },
      ]
    }
    const index = this.activeIndex
    const col = this.activeCell.col - 1
    if (index < 0) return []
    return [{ minRowIndex: index, maxRowIndex: index, minColumnIndex: col, maxColumnIndex: col }]
  }

  private inSelection({ row, col }: CellPosition) {
    const index = row - this.headerRowCount - 1
    return this.selection.some(range => inRange(range, index, col - 1))
  }

  /** `aria-selected` of a cell: in a range (or the active cell when there is no range). */
  cellSelected = (index: number, ariaCol: number) => {
    if (!this.cellSelectable) return undefined
    return this.selection.some(range => inRange(range, index, ariaCol - 1)) ? 'true' : 'false'
  }

  /** The logical edges of the ranges that a cell sits on, for the range borders of the theme. */
  rangeEdge = (index: number, ariaCol: number) => {
    if (!this.cellSelectable) return undefined
    const col = ariaCol - 1
    const edges = new Set<string>()
    for (const range of this.selection) {
      if (!inRange(range, index, col)) continue
      if (index === range.minRowIndex) edges.add('block-start')
      if (index === range.maxRowIndex) edges.add('block-end')
      if (col === range.minColumnIndex) edges.add('inline-start')
      if (col === range.maxColumnIndex) edges.add('inline-end')
    }
    const order = ['block-start', 'block-end', 'inline-start', 'inline-end']
    return edges.size > 0 ? order.filter(edge => edges.has(edge)).join(' ') : undefined
  }

  /** The fill handle is on the end corner of the last range. */
  isFillCorner = (index: number, ariaCol: number) => {
    // shortcut: no fill handle with `@rowModel`; the fill grows an engine range.
    if (!this.args.editing || !this.engineRanges) return false
    const range = this.selection[this.selection.length - 1]
    return range?.maxRowIndex === index && range.maxColumnIndex === ariaCol - 1
  }

  /** The cell at 0-based display indexes, or undefined outside the loaded rows. */
  cellRefAt(index: number, col: number): GridEditCell | undefined {
    const row = index >= 0 ? this.rowAt(index) : undefined
    const column = this.columns.all[col]
    return row && column ? { row, column } : undefined
  }

  /** The cells of a range, row by row. */
  private cellsOf(range: GridRange): GridEditCell[][] {
    const rows: GridEditCell[][] = []
    // shortcut: a range of all rows makes one array of all its cells; stream it if copies of 1M rows are slow.
    for (let i = range.minRowIndex; i <= range.maxRowIndex; i++) {
      if (this.isDetail(i)) continue
      const row: GridEditCell[] = []
      for (let c = range.minColumnIndex; c <= range.maxColumnIndex; c++) {
        const cell = this.cellRefAt(i, c)
        if (cell) row.push(cell)
      }
      rows.push(row)
    }
    return rows
  }

  /** Makes the cell at a position the one-cell range: a move with no Shift. */
  private focusSelection(position: CellPosition) {
    this._range = null
    if (!this.engineRanges) return
    const cell = this.cellRefAt(position.row - this.headerRowCount - 1, position.col - 1)
    if (cell) this.table.setFocusedCell?.(cell.row.id, cell.column.id)
  }

  /** Shift+arrows extend the last range; Ctrl+A selects all cells. */
  private rangeKey(event: KeyboardEvent): boolean {
    const table = this.table
    if (!this.cellSelectable) return false
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      if (this.engineRanges) table.selectAllCells?.()
      else this._range = { anchor: [0, 0], focus: [this.rowCount - 1, this.colCount - 1] }
      return true
    }
    const forward = this.rtl ? 'left' : 'right'
    const back = this.rtl ? 'right' : 'left'
    const directions = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: back, ArrowRight: forward }
    const direction =
      event.shiftKey && !event.ctrlKey
        ? directions[event.key as keyof typeof directions]
        : undefined
    if (!direction) return false
    event.preventDefault()
    if (!this.engineRanges) {
      this.extendOwnRange(direction)
      return true
    }
    if (!table.getFocusedCell?.()) this.focusSelection(this.activeCell)
    table.extendCellSelection?.(direction as 'up' | 'down' | 'left' | 'right')
    return true
  }

  /** Moves the focus corner of the grid range (`@rowModel`), from the active cell at first. */
  private extendOwnRange(direction: string) {
    const start: [number, number] = [this.activeIndex, this.activeCell.col - 1]
    const range = this._range ?? { anchor: start, focus: start }
    const [row, col] = range.focus
    const step = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1] }[direction] ?? [0, 0]
    const focus: [number, number] = [
      clamp(row + (step[0] ?? 0), 0, this.rowCount - 1),
      clamp(col + (step[1] ?? 0), 0, this.colCount - 1),
    ]
    this._range = { anchor: range.anchor, focus }
  }

  /** The engine cell under a mouse event, for a press (a range start) or a drag. */
  private engineCell(target: EventTarget | null) {
    if (!this.engineRanges) return undefined
    const position = this.positionOf(target)
    if (!position || position.row <= this.headerRowCount) return undefined
    const cell = this.cellRefAt(position.row - this.headerRowCount - 1, position.col - 1)
    return cell?.row.getAllCellsByColumnId()[cell.column.id]
  }

  /** A press starts a range; Shift extends the last range, Ctrl adds a range (the engine). */
  onMouseDown = (event: MouseEvent) => {
    this._keyMenu = false
    if (event.button !== 0) return
    // shortcut: a press ends the grid range (`@rowModel`); Shift+click does not extend it yet.
    if (this.onBodyCell(event.target)) this._range = null
    // A press on a cell outside the editor ends the edit with a commit, as in a spreadsheet.
    const editing = this.args.editing
    this._pressCommit = null
    if (editing?.active && this.onBodyCell(event.target)) {
      this._pressCommit = this.commitOnce(editing)
      // A value that is not valid keeps the edit open: the focus goes back into the editor after
      // the press moves it to the cell.
      const refocus = this._pressCommit.then(async ok => {
        if (ok || !editing.active) return
        await new Promise(resolve => setTimeout(resolve))
        this.focusEditor(this.editorId)
      })
      void waitForPromise(refocus)
    }
    this.engineCell(event.target)?.getSelectionStartHandler?.(this._element?.ownerDocument)(event)
  }

  onMouseOver = (event: MouseEvent) => {
    this.engineCell(event.target)?.getSelectionExtendHandler?.()(event)
    const position = this.positionOf(event.target)
    if (position && position.row > this.headerRowCount) {
      this.showTooltip(position)
      this.showNote(position)
    }
  }

  onMouseOut = (event: MouseEvent) => {
    const from = this.positionOf(event.target)
    const to = this.positionOf(event.relatedTarget)
    if (from && (from.row !== to?.row || from.col !== to.col)) {
      this.hideTooltip(from)
      this.hideNote(from)
    }
  }

  onFocusOut = (event: FocusEvent) => {
    const position = this.positionOf(event.target)
    if (position) {
      this.hideTooltip(position)
      this.hideNote(position)
    }
  }

  // Overlays (ADR 0018) -------------------------------------------------------------------------

  /** The loading message, or "No rows" for an empty grid. Outside `role=grid`, as a status. */
  get overlayMessage() {
    if (this.args.loading) return this.l.t('grid.loading')
    // A row model with no known count is still in its first load: no "No rows" yet.
    const count = this.rowModel ? this.rowModel.rowCount : this.rowCount
    return count === 0 ? this.l.t('grid.noRows') : ''
  }

  // Tooltips (ADR 0018) -------------------------------------------------------------------------

  tooltipId = `${guidFor(this)}-tooltip`

  /** The cell of the tooltip, its text and its place in the viewport. */
  @tracked tooltip: { row: number; col: number; text: string; style: SafeString } | null = null

  /**
   * The `aria-describedby` of a cell: its own description (`meta.lattice.cellDescription`), then
   * the open tooltip and the open note.
   */
  describedBy = (index: number, slot: ColumnSlot, row: GridRow) => {
    const own = slot.describe?.(row, slot.column) ? this.descriptionId(index, slot.aria) : false
    const tip = this.tooltip
    const note = this.note
    // Each cell calls this on each render: no work when nothing is open.
    if (!tip && !note) return own || undefined
    const at = this.headerRowCount + index + 1
    const on = (open: CellPosition | null) => open?.row === at && open.col === slot.aria
    const ids = [own, on(tip) && this.tooltipId, on(note) && this.noteId].filter(Boolean)
    return ids.length > 0 ? ids.join(' ') : undefined
  }

  /** `aria-invalid` of a cell, from `meta.lattice.cellInvalid`. */
  invalidFor = (row: GridRow, slot: ColumnSlot) =>
    slot.invalid?.(row, slot.column) ? 'true' : undefined

  private descriptionId = (index: number, ariaCol: number) =>
    `${guidFor(this)}-description-${index}-${ariaCol}`

  /** The descriptions of the rendered cells, in a hidden list outside `role=grid`. */
  @cached get cellDescriptions(): Array<{ id: string; text: string }> {
    const described = this.layout.slots.filter(slot => slot.rendered && slot.describe)
    if (described.length === 0) return []
    const list: Array<{ id: string; text: string }> = []
    for (const slot of this.slots) {
      const view = slot ? asRowView(slot) : undefined
      const row = view?.row
      if (!view || !row) continue
      for (const slot of described) {
        const text = slot.describe?.(row, slot.column)
        if (text) list.push({ id: this.descriptionId(view.index, slot.aria), text })
      }
    }
    return list
  }

  // Notes (contract section 11) -----------------------------------------------------------------

  noteId = `${guidFor(this)}-note`

  /** The cell of the open note and its text. */
  @tracked note: { row: number; col: number; text: string } | null = null

  hasNote = (row: GridRow, column: GridColumn) => {
    const notes = this.args.notes
    return notes !== undefined && notes.noteAt(row.id, column.id) !== undefined
  }

  private showNote(position: CellPosition) {
    const notes = this.args.notes
    if (!notes) return
    const row = this.rowAt(position.row - this.headerRowCount - 1)
    const column = this.columnAt(position.col)
    const text = row && column ? notes.noteAt(row.id, column.id) : undefined
    const old = this.note
    if (old && old.row === position.row && old.col === position.col && old.text === text) return
    // A tracked write renders all cells again: write only a change.
    if (text) this.note = { row: position.row, col: position.col, text }
    else if (old) this.note = null
  }

  private hideNote(position: CellPosition) {
    const note = this.note
    if (note && note.row === position.row && note.col === position.col) this.note = null
  }

  /**
   * Puts the note under its cell, by measurement as in `placeEditor`, and again on each scroll.
   * When the tooltip of the same cell is open, the note goes under the tooltip, so they do not
   * overlap. When the cell is not rendered, the note hides.
   */
  placeNote = modifier(
    (box: HTMLElement, [note, tip]: [CellPosition | null, CellPosition | null]) => {
      const scroller = this._scroller
      const place = () => {
        const cell = note && this.cellElement(note)
        box.hidden = !cell
        if (!cell) return
        const sameCell =
          tip !== null && note !== null && tip.row === note.row && tip.col === note.col
        const anchor =
          (sameCell && box.parentElement?.querySelector<HTMLElement>(':scope > .lt-tooltip')) ||
          cell
        Object.assign(box.style, { position: 'absolute', top: '0px', left: '0px', zIndex: '10' })
        const at = box.getBoundingClientRect()
        const scale = box.offsetWidth > 0 ? at.width / box.offsetWidth : 1
        const to = anchor.getBoundingClientRect()
        box.style.top = px((to.bottom - at.top) / (scale || 1))
        box.style.left = px((to.left - at.left) / (scale || 1))
      }
      place()
      scroller?.addEventListener('scroll', place, { passive: true })
      return () => scroller?.removeEventListener('scroll', place)
    },
  )

  private showTooltip(position: CellPosition) {
    const row = this.rowAt(position.row - this.headerRowCount - 1)
    const column = this.columnAt(position.col)
    const tip = column?.columnDef.meta?.lattice?.tooltip
    const text = row && tip ? tip(this.valueFor(row, column), row) : undefined
    if (!text) {
      // A tracked write renders all cells again: write only a change.
      if (this.tooltip) this.tooltip = null
      return
    }
    const old = this.tooltip
    if (old && old.row === position.row && old.col === position.col && old.text === text) return
    const box = this.cellElement(position)?.getBoundingClientRect()
    const style = htmlSafe(
      `position: fixed; top: ${px(box?.bottom ?? 0)}; left: ${px(box?.left ?? 0)}; z-index: 10`,
    )
    this.tooltip = { row: position.row, col: position.col, text, style }
  }

  private hideTooltip(position: CellPosition) {
    const tip = this.tooltip
    if (tip && tip.row === position.row && tip.col === position.col) this.tooltip = null
  }

  // Touch (ADR 0018) ----------------------------------------------------------------------------

  /** A touch press that stays this long, in ms, opens the context menu. */
  static LONG_PRESS = 500

  /** A long press on a body cell opens the context menu, as a right click does. */
  onPointerDown = (event: PointerEvent) => {
    if (event.pointerType !== 'touch' || !this._hasMenu) return
    const position = this.positionOf(event.target)
    if (!position || position.row <= this.headerRowCount) return
    const doc = this._element?.ownerDocument ?? document
    const { clientX: x, clientY: y, pointerId } = event
    this._stopPress?.()
    const stop = () => {
      this._stopPress = null
      clearTimeout(timer)
      doc.removeEventListener('pointermove', move, true)
      doc.removeEventListener('pointerup', stop, true)
      doc.removeEventListener('pointercancel', stop, true)
    }
    // A press that moves is a scroll: it does not open the menu.
    const move = (e: PointerEvent) => {
      if (e.pointerId === pointerId && Math.hypot(e.clientX - x, e.clientY - y) > 10) stop()
    }
    const timer = setTimeout(() => {
      stop()
      this.cellElement(position)?.focus()
      // The browser can send its own `contextmenu` after a long press: it is ignored.
      if (this.openContextMenu(position, false, x, y)) this._keyMenu = true
    }, LatticeGrid.LONG_PRESS)
    this._stopPress = stop
    doc.addEventListener('pointermove', move, true)
    doc.addEventListener('pointerup', stop, true)
    doc.addEventListener('pointercancel', stop, true)
  }

  /** Ends the long press that runs: a `contextmenu` event (Android) opens the menu in its place. */
  private _stopPress: (() => void) | null = null

  // Clipboard ---------------------------------------------------------------------------------

  private onBodyCell(target: EventTarget | null) {
    const position = this.positionOf(target)
    return position !== null && position.row > this.headerRowCount
  }

  /** Puts the ranges on the clipboard as TSV and HTML. False: not a copy from a body cell. */
  private writeClipboard(event: ClipboardEvent): boolean {
    const data = event.clipboardData
    if (!data || !this.onBodyCell(event.target)) return false
    // shortcut: many ranges copy one after the other; a spreadsheet refuses a copy of many ranges.
    const blocks = this.selection.map(range =>
      this.cellsOf(range).map(row => row.map(cell => this.textFor(cell.row, cell.column))),
    )
    data.setData('text/plain', blocks.map(toTsv).join('\n'))
    data.setData('text/html', blocks.map(toHtml).join(''))
    event.preventDefault()
    return true
  }

  onCopy = (event: ClipboardEvent) => {
    this.writeClipboard(event)
  }

  /** A copy, then a clear of the cells through `@editing` (one undo step). */
  onCut = (event: ClipboardEvent) => {
    const editing = this.args.editing
    if (!editing || !this.writeClipboard(event)) return
    const cells = this.selection.flatMap(range => this.cellsOf(range).flat())
    void waitForPromise(editing.clear(cells))
  }

  /** Pastes TSV at the start corner of the last range, through `@editing` (one undo step). */
  onPaste = (event: ClipboardEvent) => {
    const text = event.clipboardData?.getData('text/plain')
    if (!this.args.editing || !text || !this.onBodyCell(event.target)) return
    event.preventDefault()
    void waitForPromise(this.pasteText(text))
  }

  // Fill handle -------------------------------------------------------------------------------

  /** A drag of the fill handle: down or to the inline end, whichever is farther. */
  onFillStart = (event: PointerEvent) => {
    const editing = this.args.editing
    const source = this.selection[this.selection.length - 1]
    if (event.button !== 0 || !editing || !source) return
    event.preventDefault()
    event.stopPropagation()
    const doc = this._element?.ownerDocument ?? document
    let down = 0
    let right = 0
    const track = (e: PointerEvent) => {
      const position = this.positionOf(doc.elementFromPoint(e.clientX, e.clientY))
      if (!position) return
      const rows = position.row - this.headerRowCount - 1 - source.maxRowIndex
      const cols = position.col - 1 - source.maxColumnIndex
      down = rows >= cols ? Math.max(rows, 0) : 0
      right = rows >= cols ? 0 : Math.max(cols, 0)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId === event.pointerId) track(e)
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      doc.removeEventListener('pointermove', move)
      doc.removeEventListener('pointerup', end)
      doc.removeEventListener('pointercancel', end)
      if (e.type === 'pointercancel') return
      track(e)
      if (down > 0 || right > 0) void waitForPromise(this.fill(editing, source, down, right))
    }
    doc.addEventListener('pointermove', move)
    doc.addEventListener('pointerup', end)
    doc.addEventListener('pointercancel', end)
  }

  private async fill(editing: GridEditing, range: GridRange, down: number, right: number) {
    const { minRowIndex, maxRowIndex, minColumnIndex, maxColumnIndex } = range
    const span = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => from + i)
    const at = (r: number, c: number) => this.cellRefAt(r, c)
    const real = (cells: Array<GridEditCell | undefined>) => cells.filter(c => c !== undefined)
    const lines =
      down > 0
        ? span(minColumnIndex, maxColumnIndex).map(c => ({
            source: real(span(minRowIndex, maxRowIndex).map(r => at(r, c))),
            target: real(span(1, down).map(k => at(maxRowIndex + k, c))),
          }))
        : span(minRowIndex, maxRowIndex).map(r => ({
            source: real(span(minColumnIndex, maxColumnIndex).map(c => at(r, c))),
            target: real(span(1, right).map(k => at(r, maxColumnIndex + k))),
          }))
    await editing.fill(lines)
    // The range grows over the filled cells.
    const first = at(minRowIndex, minColumnIndex)
    const last = at(
      Math.min(maxRowIndex + down, this.rowCount - 1),
      Math.min(maxColumnIndex + right, this.colCount - 1),
    )
    if (first && last) {
      this.table.selectCellRange?.({
        anchorRowId: first.row.id,
        anchorColumnId: first.column.id,
        focusRowId: last.row.id,
        focusColumnId: last.column.id,
      })
    }
  }

  /**
   * Ctrl+D copies the top row of the range into the rows under it, and Ctrl+R copies the first
   * column into the columns at its inline end, as spreadsheets do. In one row (or one column),
   * the source is the row above (or the column at the inline start). It is one undo step, through
   * the same `fill` as the fill handle. A row number cell is never a source or a target.
   */
  private async fillKey(editing: GridEditing, range: GridRange, way: 'down' | 'right') {
    const { minRowIndex, maxRowIndex, minColumnIndex, maxColumnIndex } = range
    const span = (from: number, to: number) =>
      Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i)
    const at = (r: number, c: number) => {
      const cell = this.cellRefAt(r, c)
      return cell?.column.columnDef.meta?.lattice?.rowNumber === true ? undefined : cell
    }
    const real = (cells: Array<GridEditCell | undefined>) => cells.filter(c => c !== undefined)
    const lines =
      way === 'down'
        ? span(minColumnIndex, maxColumnIndex).map(c => {
            const from = minRowIndex === maxRowIndex ? minRowIndex - 1 : minRowIndex
            return {
              source: real([at(from, c)]),
              target: real(span(from + 1, maxRowIndex).map(r => at(r, c))),
            }
          })
        : span(minRowIndex, maxRowIndex).map(r => {
            const from = minColumnIndex === maxColumnIndex ? minColumnIndex - 1 : minColumnIndex
            return {
              source: real([at(r, from)]),
              target: real(span(from + 1, maxColumnIndex).map(c => at(r, c))),
            }
          })
    const filled = lines.filter(line => line.source.length > 0 && line.target.length > 0)
    if (filled.length > 0) await editing.fill(filled)
  }

  // Cell edit (`@editing`) --------------------------------------------------------------------

  editorId = `${guidFor(this)}-editor`

  /** The cell in edit, as `aria-rowindex` and `aria-colindex`. It can differ from the active cell. */
  @tracked private _editPosition: CellPosition | null = null

  get editPosition(): CellPosition | null {
    const editing = this.args.editing
    return editing?.active || editing?.activeRow ? this._editPosition : null
  }

  /** The edit mode of the edited column: `popup` puts the editor under the cell. */
  get editMode() {
    return this.args.editing?.active?.column.columnDef.meta?.lattice?.editMode ?? 'cell'
  }

  /** The fields of a full-row edit: the rendered columns that `@editing` can edit. */
  get rowEditFields(): GridRowEditorField[] {
    const editing = this.args.editing
    const row = editing?.activeRow
    if (!editing || !row) return []
    return this.layout.slots
      .filter(slot => slot.rendered && editing.canEdit({ row, column: slot.column }))
      .map(slot => ({
        column: slot.column,
        id: `${this.editorId}-${slot.column.id}`,
        label: this.headerLabelFor(slot.column),
      }))
  }

  /** The 1-based number of the edited row, for the name of the row editor. */
  get editRowNumber() {
    return this._editPosition ? this._editPosition.row - this.headerRowCount : 0
  }

  get editInvalid() {
    return (this.args.editing?.errors.length ?? 0) > 0
  }

  /** Enter or F2 opens the editor; a typed key opens it with the key; Ctrl+Z and Ctrl+Y. */
  private editKey(event: KeyboardEvent, position: CellPosition): boolean {
    const editing = this.args.editing
    if (!editing) return false
    const ctrl = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (ctrl && (key === 'z' || key === 'y')) {
      event.preventDefault()
      void waitForPromise(key === 'y' || event.shiftKey ? editing.redo() : editing.undo())
      return true
    }
    if (ctrl && !event.shiftKey && !event.altKey && (key === 'd' || key === 'r')) {
      const range = this.selection[this.selection.length - 1]
      // shortcut: no keyboard fill with `@rowModel`, as no fill handle; the fill reads loaded rows.
      if (!this.engineRanges || !range) return false
      // The browser binds these keys to a bookmark and a reload.
      event.preventDefault()
      void waitForPromise(this.fillKey(editing, range, key === 'd' ? 'down' : 'right'))
      return true
    }
    const index = position.row - this.headerRowCount - 1
    // Enter on a group row toggles it; a group row has no editor.
    if (this.isToggleRow(index)) return false
    const cell = this.cellRefAt(index, position.col - 1)
    if (!cell || !editing.canEdit(cell)) return false
    // Space stays the row selection key.
    const typed = event.key.length === 1 && event.key !== ' ' && !ctrl && !event.altKey
    if (event.key !== 'Enter' && event.key !== 'F2' && !typed) return false
    event.preventDefault()
    this.startEdit(position, cell, typed ? event.key : undefined)
    return true
  }

  /** Opens the editor on the cell (or the row editor), then moves the focus into it. */
  private startEdit(position: CellPosition, cell: GridEditCell, text?: string) {
    const editing = this.args.editing
    if (!editing) return
    this._editPosition = position
    // A pointer edit can start on a cell that is not the active cell yet.
    this.activate(position, false)
    let focusId = this.editorId
    if (editing.mode === 'row' && editing.beginRow) {
      // Full-row edit: one editor for each column; the focus goes to the field of the cell.
      editing.beginRow(cell.row, this.columns.all)
      focusId = `${this.editorId}-${cell.column.id}`
    } else {
      editing.begin(cell, text)
    }
    void waitForPromise(renderSettled().then(() => this.focusEditor(focusId)))
  }

  /**
   * Focuses the element with the editor ID. When that element cannot take the focus (a
   * fieldset, the root of a calendar), the focus goes to its checked or current item, else to
   * its first control.
   */
  private focusEditor(id: string) {
    const doc = this._element?.ownerDocument
    const element = doc?.getElementById(id)
    if (!element || element.contains(doc?.activeElement ?? null)) return
    element.focus()
    if (element.contains(doc?.activeElement ?? null)) return
    const inner =
      element.querySelector<HTMLElement>(':checked, [tabindex="0"]') ??
      element.querySelector<HTMLElement>(FOCUSABLE)
    inner?.focus()
  }

  /** The commit of a press or a focus change: only one at a time, and only while in edit. */
  private _pressCommit: Promise<boolean> | null = null
  private commitOnce(editing: GridEditing): Promise<boolean> {
    // The edit machine is strict: a second commit while the first validates would throw.
    if (editing.state !== 'editing') return Promise.resolve(false)
    return editing.commit()
  }

  /** With `@stopEditingWhenCellsLoseFocus`: the focus goes outside the overlay, so the edit saves. */
  onEditorFocusOut = (event: FocusEvent) => {
    const editing = this.args.editing
    if (!this.args.stopEditingWhenCellsLoseFocus || !editing?.active) return
    const to = event.relatedTarget
    const overlay = event.currentTarget as HTMLElement
    if (!(to instanceof Node) || overlay.contains(to)) return
    void waitForPromise(this.commitOnce(editing))
  }

  /** With `@stopEditingWhenCellsLoseFocus`: a press outside the grid saves the edit. */
  saveOnOutsidePress = modifier((root: HTMLElement, [enabled]: [boolean | undefined]) => {
    if (!enabled) return
    const doc = root.ownerDocument
    const press = (event: PointerEvent) => {
      const editing = this.args.editing
      if (!editing?.active || (event.target instanceof Node && root.contains(event.target))) return
      void waitForPromise(this.commitOnce(editing))
    }
    doc.addEventListener('pointerdown', press, true)
    return () => doc.removeEventListener('pointerdown', press, true)
  })

  /** Escape cancels; Enter commits and moves down; Tab commits and moves to the inline end. */
  onEditorKeyDown = (event: KeyboardEvent) => {
    const editing = this.args.editing
    // A key that the control used (a list in the editor closes on Escape) is not the grid key.
    if ((!editing?.active && !editing?.activeRow) || event.defaultPrevented) return
    const edited = this.editPosition ?? this.activeCell
    if (editing.activeRow) {
      // Full-row edit: Tab moves between the fields; Enter saves the row and moves down.
      if (event.key !== 'Enter') return
      event.preventDefault()
      void waitForPromise(this.commitRowAndMove(editing, edited, event.shiftKey ? -1 : 1))
      return
    }
    const back = event.shiftKey ? -1 : 1
    const step = event.key === 'Enter' ? [back, 0] : event.key === 'Tab' ? [0, back] : null
    if (!step) return
    const move = () => this.commitAndMove(editing, edited, step[0] ?? 0, step[1] ?? 0)
    if (event.key === 'Enter' && event.target instanceof HTMLButtonElement) {
      // Enter clicks the button (a calendar day) after this event: save after that click.
      void waitForPromise(new Promise(resolve => setTimeout(resolve)).then(move))
      return
    }
    event.preventDefault()
    void waitForPromise(move())
  }

  /**
   * Escape cancels the edit. It runs in the capture phase: a control can stop the key in the
   * bubble phase (a closed combobox clears its text). A layer in the editor that Escape closes
   * (a list, a popover) cancels the key first, and then the edit stays open.
   */
  onEditorEscape = (event: KeyboardEvent) => {
    const editing = this.args.editing
    if (event.key !== 'Escape' || event.defaultPrevented) return
    if (!editing?.active && !editing?.activeRow) return
    event.preventDefault()
    const edited = this.editPosition ?? this.activeCell
    editing.cancel()
    this.activate(edited)
  }

  private async commitRowAndMove(editing: GridEditing, { row, col }: CellPosition, rows: number) {
    if (!(await editing.commitRow?.())) return
    const next = {
      row: clamp(row + rows, this.headerRowCount + 1, this.headerRowCount + this.rowCount),
      col,
    }
    this.activate(next)
    this.focusSelection(next)
  }

  private async commitAndMove(
    editing: GridEditing,
    { row, col }: CellPosition,
    rows: number,
    cols: number,
  ) {
    if (!(await editing.commit())) return
    const next = {
      row: clamp(row + rows, this.headerRowCount + 1, this.headerRowCount + this.rowCount),
      col: clamp(col + cols, 1, this.colCount),
    }
    this.activate(next)
    this.focusSelection(next)
  }

  /**
   * Puts the editor on the edited cell. It measures where the editor lands and moves it by the
   * difference, so it works in any containing block and with a scaled page. It does this again
   * on each scroll, so the editor follows its cell. The edited row is held (ADR 0002, amendment 1):
   * when the cell leaves the view, the editor is clipped, not hidden, so its control keeps focus.
   */
  placeEditor = modifier((editor: HTMLElement, [position]: [CellPosition | null]) => {
    const scroller = this._scroller
    const place = () => {
      const cell = position && this.cellElement(position)
      const view = scroller?.getBoundingClientRect()
      if (!cell || !view) return
      // A popup editor can be larger than the cell (a calendar): the cell size is its minimum.
      const popup = editor.dataset['ltEditMode'] === 'popup'
      Object.assign(editor.style, {
        position: 'absolute',
        top: '0px',
        left: '0px',
        width: popup ? 'max-content' : px(cell.offsetWidth),
        minWidth: popup ? px(cell.offsetWidth) : '',
        minHeight: px(cell.offsetHeight),
      })
      editor.style.setProperty('--lt-editor-block-size', px(cell.offsetHeight))
      const box = cell.getBoundingClientRect()
      const at = editor.getBoundingClientRect()
      const scale = editor.offsetWidth > 0 ? at.width / editor.offsetWidth : 1
      // The sticky header and the total row cover the ends of the view.
      const ratio = scroller && scroller.offsetHeight > 0 ? view.height / scroller.offsetHeight : 1
      const top = view.top + this.headerHeight * ratio
      const bottom = view.bottom - this.footerHeight * ratio
      // A popup editor opens under the cell, so the cell stays in view. When it does not fit
      // under the cell, it opens over the cell; when it fits neither, it moves up into the view.
      const under = box.bottom + at.height <= bottom
      const over = box.top - at.height >= top
      const y = !popup
        ? box.top
        : under
          ? box.bottom
          : over
            ? box.top - at.height
            : Math.max(top, bottom - at.height)
      editor.style.top = px((y - at.top) / (scale || 1))
      editor.style.left = px((box.left - at.left) / (scale || 1))
      const out =
        box.bottom <= top || box.top >= bottom || box.right <= view.left || box.left >= view.right
      editor.toggleAttribute('data-lt-offscreen', out)
      editor.style.clipPath = out ? 'inset(50%)' : ''
    }
    place()
    scroller?.addEventListener('scroll', place, { passive: true })
    return () => scroller?.removeEventListener('scroll', place)
  })

  /**
   * Puts the row editor over the edited row, and each field over its cell, by measurement as in
   * `placeEditor`. It does this again on each scroll.
   */
  placeRowEditor = modifier((box: HTMLElement, [position]: [CellPosition | null]) => {
    const scroller = this._scroller
    const place = () => {
      // Only a row of this grid: a detail row can hold a nested grid with the same indexes.
      const row =
        position &&
        this._element?.querySelector<HTMLElement>(
          `:scope > .lt-scroller > .lt-sizer > .lt-body > .lt-row[aria-rowindex="${position.row}"]`,
        )
      const view = scroller?.getBoundingClientRect()
      if (!row || !view || !scroller) return
      Object.assign(box.style, {
        position: 'absolute',
        top: '0px',
        left: '0px',
        width: px(scroller.clientWidth),
        minHeight: px(row.offsetHeight),
      })
      const at = box.getBoundingClientRect()
      const scale = box.offsetWidth > 0 ? at.width / box.offsetWidth : 1
      const rowBox = row.getBoundingClientRect()
      box.style.top = px((rowBox.top - at.top) / (scale || 1))
      box.style.left = px((view.left - at.left) / (scale || 1))
      for (const field of box.querySelectorAll<HTMLElement>('[data-column-id]')) {
        const id = field.dataset['columnId'] ?? ''
        const cell = row.querySelector<HTMLElement>(`:scope > [data-column-id="${CSS.escape(id)}"]`)
        if (!cell) continue
        const cellBox = cell.getBoundingClientRect()
        Object.assign(field.style, {
          position: 'absolute',
          top: '0px',
          left: px((cellBox.left - view.left) / (scale || 1)),
          width: px(cell.offsetWidth),
          height: px(cell.offsetHeight),
        })
      }
    }
    place()
    scroller?.addEventListener('scroll', place, { passive: true })
    return () => scroller?.removeEventListener('scroll', place)
  })

  // Saved state (ADR 0011) -------------------------------------------------------------------

  /** The scroll offset (virtual px, ADR 0003) and the active cell that the user chose. */
  readState(): Required<GridHostState> {
    const active = this._active ? this.activeCell : null
    const row = active ? this.rowAt(active.row - this.headerRowCount - 1) : undefined
    const column = active ? this.columnAt(active.col) : undefined
    return {
      scroll: {
        top: this.rowState.virtualizer.scrollOffset ?? 0,
        left: this.colState.virtualizer.scrollOffset ?? 0,
      },
      activeCell: row && column ? { rowId: this.rowIdOf(row), columnId: column.id } : null,
    }
  }

  applyState(state: GridHostState) {
    if (state.scroll) {
      this.rowState.virtualizer.scrollToOffset(state.scroll.top)
      this.colState.virtualizer.scrollToOffset(state.scroll.left)
    }
    if (state.activeCell === undefined) return
    const ref = state.activeCell
    const col = ref ? this.columns.all.findIndex(c => c.id === ref.columnId) : -1
    const index = ref && col >= 0 ? this.indexOfRow(ref.rowId) : -1
    this._active = index < 0 ? null : { row: this.headerRowCount + index + 1, col: col + 1 }
  }

  // Sorting -------------------------------------------------------------------------------------

  private toggleSort(position: CellPosition, event: Event) {
    const column = this.columnAt(position.col)
    if (column) this.sortBy(column, event)
  }

  private sortBy(column: GridColumn, event: Event) {
    if (!column.getCanSort?.()) return
    column.getToggleSortingHandler?.()?.(event)
    this.announceSort(column)
  }

  /** True for an event from a header slot or a control in the label: no sort and no drag. */
  private inSlot = (event: Event) =>
    event.target instanceof Element &&
    (event.target.closest('.lt-header-slot') !== null ||
      event.target.closest(WIDGET_CONTROL) !== null)

  onHeaderClick = (column: GridColumn, event: MouseEvent) => {
    if (this._suppressClick) {
      this._suppressClick = false
      return
    }
    if (!this.inSlot(event)) this.sortBy(column, event)
  }

  // Resize --------------------------------------------------------------------------------------

  /** A separator needs the column resizing feature, and `enableResizing` not false. */
  canResize = (column: GridColumn) =>
    this.table.setColumnSizing !== undefined &&
    column.getSize !== undefined &&
    column.getCanResize?.() === true

  private resize(column: GridColumn, size: number, phase: 'move' | 'end') {
    // A resize takes a flex column out of flex, so the next flex pass keeps its size.
    this.flexState().fixed.add(column.id)
    const next = Math.round(clamp(size, minSizeOf(column), maxSizeOf(column)))
    this.table.setColumnSizing?.(old => ({ ...old, [column.id]: next }))
    this.args.onColumnResize?.(column.id, next, phase)
  }

  onResizeKey = (column: GridColumn, event: KeyboardEvent) => {
    const forward = this.rtl ? -1 : 1
    const step = event.key === 'ArrowRight' ? forward : event.key === 'ArrowLeft' ? -forward : 0
    if (step === 0) return
    event.preventDefault()
    event.stopPropagation()
    this.resize(column, sizeOf(column) + step * RESIZE_STEP, 'end')
  }

  onResizeStart = (column: GridColumn, event: PointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget
    if (!(handle instanceof HTMLElement)) return
    const cell = handle.parentElement ?? handle
    // Pointer px to CSS px: a transform on the page (a zoom, a scale) changes the ratio.
    const ratio = cell.offsetWidth > 0 ? cell.getBoundingClientRect().width / cell.offsetWidth : 1
    const startX = event.clientX
    const startSize = sizeOf(column)
    const direction = this.rtl ? -1 : 1
    const doc = handle.ownerDocument
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      this.resize(column, startSize + (direction * (e.clientX - startX)) / (ratio || 1), 'move')
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      doc.removeEventListener('pointermove', move)
      doc.removeEventListener('pointerup', end)
      doc.removeEventListener('pointercancel', end)
      this.args.onColumnResize?.(column.id, sizeOf(column), 'end')
      try {
        if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId)
      } catch {
        // An event that a test makes has no pointer to capture.
      }
    }
    doc.addEventListener('pointermove', move)
    doc.addEventListener('pointerup', end)
    doc.addEventListener('pointercancel', end)
    try {
      handle.setPointerCapture(event.pointerId)
    } catch {
      // An event that a test makes has no pointer to capture.
    }
  }

  stopClick = (event: MouseEvent) => event.stopPropagation()

  /** The row header has a separator when the app takes row resizes (`@onRowResize`). */
  get canResizeRows() {
    return this.args.onRowResize !== undefined && !this.rowModel
  }

  private resizeRow(row: GridRow, size: number, phase: 'move' | 'end') {
    const id = this.rowIdOf(row)
    const next = Math.round(clamp(size, MIN_ROW_SIZE, MAX_ROW_SIZE))
    // The grid shows a drag step at once; after the end, the row has its `@rowSizes` height.
    this._rowDraft = phase === 'move' ? { id, size: next } : null
    this.args.onRowResize?.(id, next, phase)
  }

  onRowResizeKey = (row: GridRow, index: number, event: KeyboardEvent) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    event.stopPropagation()
    this.resizeRow(row, this.heightAt(index) + step * RESIZE_STEP, 'end')
  }

  onRowResizeStart = (row: GridRow, index: number, event: PointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const handle = event.currentTarget
    if (!(handle instanceof HTMLElement)) return
    const cell = handle.parentElement ?? handle
    // Pointer px to CSS px: a transform on the page (a zoom, a scale) changes the ratio.
    const ratio =
      cell.offsetHeight > 0 ? cell.getBoundingClientRect().height / cell.offsetHeight : 1
    const startY = event.clientY
    const startSize = this.heightAt(index)
    const doc = handle.ownerDocument
    let size = startSize
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      size = startSize + (e.clientY - startY) / (ratio || 1)
      this.resizeRow(row, size, 'move')
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      doc.removeEventListener('pointermove', move)
      doc.removeEventListener('pointerup', end)
      doc.removeEventListener('pointercancel', end)
      this.resizeRow(row, size, 'end')
      try {
        if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId)
      } catch {
        // An event that a test makes has no pointer to capture.
      }
    }
    doc.addEventListener('pointermove', move)
    doc.addEventListener('pointerup', end)
    doc.addEventListener('pointercancel', end)
    try {
      handle.setPointerCapture(event.pointerId)
    } catch {
      // An event that a test makes has no pointer to capture.
    }
  }

  /** A double click on the row separator gives the row the row height again. */
  onRowResizeDoubleClick = (row: GridRow, event: MouseEvent) => {
    event.stopPropagation()
    this.resizeRow(row, this.rowHeight, 'end')
  }

  /** A double click on the separator sizes the column to its content. */
  onResizeDoubleClick = (column: GridColumn, event: MouseEvent) => {
    event.stopPropagation()
    this.autoSizeColumns([column.id])
  }

  // Flex widths and auto-size (contract section 11, ADR 0019) ---------------------------------

  /**
   * The flex state of each table. `fixed`: the flex columns that a resize or an auto-size took
   * out of flex. `key`: the width and the fixed sizes of the last flex pass, because the same
   * input needs no pass. A new `@table` has its own sizes, so it gets its own state and a pass.
   */
  private _flex = new WeakMap<GridTable, { fixed: Set<string>; key: string }>()
  private _flexFrame = 0

  /**
   * The flex state of the current table (`@table`, or the table that the grid owns). The state is
   * not tracked, so a modifier can make it in the render transaction.
   */
  private flexState() {
    const table = this.table
    let state = this._flex.get(table)
    if (!state) {
      state = { fixed: new Set(), key: '' }
      this._flex.set(table, state)
    }
    return state
  }

  private isFlex = (column: GridColumn) =>
    (column.columnDef.flex ?? 0) > 0 && !this.flexState().fixed.has(column.id)

  /** The table as core `applyFlexWidths` and `autoSizeColumns` read it. */
  private get sizingTable() {
    const table = this.table
    const sized = (c: GridColumn) => ({
      id: c.id,
      columnDef: {
        flex: this.isFlex(c) ? c.columnDef.flex : 0,
        minSize: c.columnDef.minSize ?? MIN_COLUMN_SIZE,
        maxSize: c.columnDef.maxSize ?? MAX_COLUMN_SIZE,
      },
      getSize: () => sizeOf(c),
    })
    return {
      getAllLeafColumns: () => table.getAllLeafColumns().map(sized),
      getVisibleLeafColumns: () => this.columns.all.map(sized),
      setColumnSizing: (updater: (old: Record<string, number>) => Record<string, number>) =>
        table.setColumnSizing?.(updater),
    }
  }

  /** Runs a flex pass in the next frame: a size write in a ResizeObserver callback can loop. */
  private scheduleFlex() {
    if (this._flexFrame !== 0 || !this.columns.all.some(this.isFlex)) return
    void waitForPromise(
      new Promise<void>(done => {
        this._flexFrame = requestAnimationFrame(() => {
          this._flexFrame = 0
          this.applyFlex()
          done()
        })
      }),
    )
  }

  private applyFlex() {
    const scroller = this._scroller
    const all = this.columns.all
    if (!scroller || !this.table.setColumnSizing || !all.some(this.isFlex)) return
    const width = scroller.clientWidth
    const key = `${width}:${all.map(c => (this.isFlex(c) ? c.id : sizeOf(c))).join()}`
    const flex = this.flexState()
    if (width <= 0 || key === flex.key) return
    flex.key = key
    applyFlexWidths(this.sizingTable, width)
  }

  /**
   * The grid API of the header slots and the floating filters (`@grid`). With no IDs, it sizes
   * the columns that have a separator: a column that cannot resize keeps its size.
   */
  headerApi: GridHeaderApi = {
    autoSizeColumns: columnIds =>
      this.autoSizeColumns(
        columnIds ?? this.columns.all.filter(c => this.canResize(c)).map(c => c.id),
      ),
  }

  /** Sizes columns to their widest rendered content (`GridStateHandle.autoSizeColumns`). */
  autoSizeColumns(columnIds?: ReadonlyArray<string>) {
    if (!this.table.setColumnSizing) return
    const sizes = autoSizeEngine(this.sizingTable, c => this.measureColumn(c.id), columnIds)
    for (const [id, size] of Object.entries(sizes)) {
      this.flexState().fixed.add(id)
      this.args.onColumnResize?.(id, size, 'end')
    }
  }

  /**
   * The width of the widest rendered content of a column, in CSS px: the header label and slot,
   * and the body and total cells. Undefined when no cell of the column is rendered.
   */
  private measureColumn(id: string): number | undefined {
    // shortcut: only the rendered rows and columns; a column outside the column range keeps its size.
    const cells = this._element?.querySelectorAll<HTMLElement>(
      `:scope > .lt-scroller > .lt-sizer > * > .lt-row:not(.lt-floating-row) > [data-column-id="${CSS.escape(id)}"]`,
    )
    if (!cells || cells.length === 0) return undefined
    const range = document.createRange()
    const widthOf = (node: Node, scale: number) => {
      range.selectNodeContents(node)
      return range.getBoundingClientRect().width / scale
    }
    let widest = 0
    for (const cell of cells) {
      const scale = cell.offsetWidth > 0 ? cell.getBoundingClientRect().width / cell.offsetWidth : 1
      const style = getComputedStyle(cell)
      const frame =
        parseFloat(style.paddingInlineStart) +
        parseFloat(style.paddingInlineEnd) +
        parseFloat(style.borderInlineEndWidth)
      const parts = cell.classList.contains('lt-header-cell')
        ? [...cell.querySelectorAll(':scope > .lt-header-label, :scope > .lt-header-slot')]
        : [cell]
      const content = parts.reduce((n, part) => n + widthOf(part, scale || 1), 0)
      // One px more: a text width with a fraction must not round down to an ellipsis.
      widest = Math.max(widest, content + frame + 1)
    }
    return widest
  }

  // Auto-generated columns (contract section 11) ------------------------------------------------

  /** True when the table has no columns and has rows: the grid makes columns from the rows. */
  get wantsAutoColumns() {
    const table = this.table
    return (
      this.args.data === undefined &&
      !this.rowModel &&
      table.getAllLeafColumns().length === 0 &&
      table.getRowModel().rows.length > 0
    )
  }

  /** Sets the auto columns after the render in which the first rows show. */
  syncAutoColumns = modifier((_el: HTMLElement, [wanted]: [boolean]) => {
    if (wanted) void waitForPromise(Promise.resolve().then(() => this.setAutoColumns()))
  })

  /** A table with no columns gets a column for each key of its first rows. */
  private setAutoColumns() {
    const table = this.table
    if (this.rowModel || table.getAllLeafColumns().length > 0) return
    // `setOptions` is not in `GridTable`: its updater type is the table options of the app.
    const setOptions: unknown = Reflect.get(table, 'setOptions')
    if (!is.function(setOptions)) return
    const columns = autoColumns(table.getRowModel().rows.map(row => row.original))
    if (columns.length === 0) return
    Reflect.apply(setOptions, table, [(old: object) => ({ ...old, columns })])
  }

  // Aligned grids (contract section 11) ---------------------------------------------------------

  private _alignment: GridAlignment | null = null
  private _leaveAlignment: (() => void) | null = null

  /** The column state that aligned grids share: a change of it runs `syncAligned`. */
  get alignedKey() {
    return JSON.stringify(this.alignedColumns())
  }

  alignedColumns(): AlignedColumns {
    const table = this.table
    const leaves = table.getAllLeafColumns()
    return {
      sizes: Object.fromEntries(leaves.map(c => [c.id, sizeOf(c)])),
      order: this.columns.all.map(c => c.id),
      visible: Object.fromEntries(leaves.map(c => [c.id, c.getIsVisible?.() ?? true])),
    }
  }

  alignColumns(state: AlignedColumns) {
    const table = this.table
    const leaves = table.getAllLeafColumns()
    const sizes: Record<string, number> = {}
    const visible: Record<string, boolean> = {}
    for (const c of leaves) {
      const size = state.sizes[c.id]
      if (size !== undefined && size !== sizeOf(c)) sizes[c.id] = size
      const shown = state.visible[c.id]
      if (shown !== undefined && shown !== (c.getIsVisible?.() ?? true)) visible[c.id] = shown
    }
    // The order is the visible order: the column order state is an engine atom, and a read of
    // it in a render can dirty it. Hidden columns keep their place at the end.
    const ids = new Set(leaves.map(c => c.id))
    const own = this.columns.all.map(c => c.id)
    const shared = state.order.filter(id => ids.has(id))
    const ownShared = own.filter(id => shared.includes(id))
    const sameOrder = ownShared.every((id, i) => shared[i] === id)
    const order = [...shared, ...leaves.map(c => c.id).filter(id => !shared.includes(id))]
    // `syncAligned` calls this after the render, so it can write.
    if (Object.keys(sizes).length > 0) table.setColumnSizing?.(old => ({ ...old, ...sizes }))
    if (Object.keys(visible).length > 0) {
      table.setColumnVisibility?.(old => ({ ...old, ...visible }))
    }
    if (!sameOrder) table.setColumnOrder?.(order)
  }

  /** The offset that an aligned grid set: the scroll event of it is not sent back. */
  private _alignedLeft: number | null = null

  alignScroll(left: number) {
    const scroller = this._scroller
    // Less than 1 px: a scaled page rounds `scrollLeft`, so an exact compare sends it back and forth.
    if (!scroller || Math.abs(scroller.scrollLeft - left) < 1) return
    scroller.scrollLeft = left
    // Keep the offset that the browser applied: a narrower grid clamps it, and that scroll event
    // must not go back.
    this._alignedLeft = scroller.scrollLeft
  }

  /** Sends a horizontal scroll to the aligned grids, but not one that came from them. */
  private scrolledAligned(scroller: HTMLElement) {
    const left = scroller.scrollLeft
    // The offset stays until the user moves this grid: a vertical scroll or a second event of
    // the same offset is not sent back.
    const echo = this._alignedLeft !== null && Math.abs(left - this._alignedLeft) < 1
    if (echo) return
    this._alignedLeft = null
    this.args.aligned?.scrolled(this, left)
  }

  /**
   * Joins `@aligned` on the first run; later runs send a column change to the other grids. The
   * work waits until the render ends: it reads and writes the other tables, and a modifier
   * tracks what it reads.
   */
  syncAligned = modifier(
    (_el: HTMLElement, [alignment, key]: [GridAlignment | undefined, string | undefined]) => {
      void key
      void waitForPromise(
        Promise.resolve().then(() => {
          if (alignment === this._alignment) {
            alignment?.columnsChanged(this)
            return
          }
          this._leaveAlignment?.()
          this._alignment = alignment ?? null
          this._leaveAlignment = alignment ? alignment.join(this) : null
        }),
      )
    },
  )

  override willDestroy() {
    super.willDestroy()
    // A flex frame that is still to run finds no scroller and does nothing.
    this._leaveAlignment?.()
    this.builtModel.clear()
  }

  // Reorder -------------------------------------------------------------------------------------

  onHeaderPointerDown = (column: GridColumn, event: PointerEvent) => {
    const table = this.table
    this._suppressClick = false
    if (event.button !== 0 || !table.setColumnOrder || this.inSlot(event)) return
    const header = event.currentTarget
    if (!(header instanceof HTMLElement)) return
    const doc = header.ownerDocument
    const startX = event.clientX
    let dragging = false
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      if (!dragging && Math.abs(e.clientX - startX) >= DRAG_THRESHOLD) {
        dragging = true
        header.setAttribute('data-dragging', '')
      }
    }
    const end = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      doc.removeEventListener('pointermove', move)
      doc.removeEventListener('pointerup', end)
      doc.removeEventListener('pointercancel', end)
      header.removeAttribute('data-dragging')
      if (!dragging || e.type === 'pointercancel') return
      // The click after a drag must not sort. The next press clears this.
      this._suppressClick = true
      const target = doc
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest<HTMLElement>('.lt-header-cell[data-column-id]')
      const targetId = target && this.contains(target) ? target.dataset['columnId'] : undefined
      if (targetId && targetId !== column.id) this.moveColumn(column.id, targetId)
    }
    doc.addEventListener('pointermove', move)
    doc.addEventListener('pointerup', end)
    doc.addEventListener('pointercancel', end)
  }

  private moveColumn(sourceId: string, targetId: string) {
    const ids = this.table.getAllLeafColumns().map(c => c.id)
    const from = ids.indexOf(sourceId)
    const to = ids.indexOf(targetId)
    if (from < 0 || to < 0) return
    ids.splice(from, 1)
    ids.splice(to, 0, sourceId)
    this.table.setColumnOrder?.(ids)
  }

  <template>
    {{~! The template form (ADR 0028): the declarations render first, and render no element. ~}}
    {{~#if (has-block 'columns')~}}
      <DeclareMode @registry={{this.registry}} @locale={{this.l}} as |g|>{{yield
          g
          to='columns'
        }}</DeclareMode>
    {{~else if (has-block)~}}
      <DeclareMode @registry={{this.registry}} @locale={{this.l}} as |g|>{{yield g}}</DeclareMode>
    {{~/if~}}
    {{#if (has-block 'toolbar')}}
      <div class='lt-toolbar-region'>{{yield this.chromeApi to='toolbar'}}</div>
    {{/if}}
    <div
      class='lt-grid-root'
      dir={{this.dir}}
      style={{if (has-block 'sideBar') SPLIT_STYLE}}
      {{this.saveOnOutsidePress @stopEditingWhenCellsLoseFocus}}
    >
      <div
        class='lt-grid'
        role={{this.role}}
        aria-label={{@label}}
        aria-rowcount={{this.ariaRowCount}}
        aria-colcount={{this.colCount}}
        aria-multiselectable={{if this.multiselectable 'true'}}
        aria-busy={{if @loading 'true'}}
        data-lt-density={{this.density}}
        data-lt-borders='rows'
        style={{this.gridStyle (has-block 'sideBar')}}
        ...attributes
        {{on 'focusin' this.onFocusIn}}
        {{on 'keydown' this.onKeyDown}}
        {{on 'dblclick' this.onDoubleClick}}
        {{on 'click' this.onClick}}
        {{on 'mousedown' this.onMouseDown}}
        {{on 'mouseover' this.onMouseOver}}
        {{on 'mouseout' this.onMouseOut}}
        {{on 'focusout' this.onFocusOut}}
        {{on 'pointerdown' this.onPointerDown}}
        {{on 'copy' this.onCopy}}
        {{on 'cut' this.onCut}}
        {{on 'paste' this.onPaste}}
        {{on 'contextmenu' (fn this.onContextMenu (has-block 'contextMenu'))}}
        {{this.noteMenuBlock (has-block 'contextMenu')}}
      >
        <div
          class='lt-scroller'
          {{this.setup}}
          {{VirtualScroll this.rowState}}
          {{VirtualScroll this.colState}}
          {{this.syncRows
            this.rowCount
            this.rowHeight
            this.overscan
            this.headerHeight
            this.footerHeight
            this.pinnedTopHeight
            this.pinnedBottomHeight
            this.measured
            this.display
            this.rowSizes
          }}
          {{this.syncModel this.rowModel this.rangeStart this.rangeEnd this.rowModel.queryKey}}
          {{this.syncAligned @aligned (if @aligned this.alignedKey)}}
          {{this.syncAutoColumns this.wantsAutoColumns}}
          {{this.syncCols
            this.columns.centerSizes
            this.columns.startWidth
            this.columns.endWidth
            this.rtl
            @table
          }}
        >
          <div class='lt-sizer' style={{this.sizerStyle}}>
            <div class='lt-header' role='rowgroup'>
              {{#each this.groupRows key='key' as |group|}}
                <div
                  class='lt-row lt-header-row'
                  role='row'
                  aria-rowindex={{group.aria}}
                  style={{this.rowWidthStyle}}
                >
                  {{#each group.cells key='key' as |cell|}}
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
              {{/each}}
              <div
                class='lt-row lt-header-row'
                role='row'
                aria-rowindex={{this.leafHeaderRow}}
                style={{this.rowWidthStyle}}
              >
                {{#each this.layout.slots key='key' as |slot|}}
                  {{#if slot.rendered}}
                    {{#if slot.gap}}
                      <div class='lt-spacer' aria-hidden='true' style={{slot.gap}}></div>
                    {{/if}}
                    <div
                      class='lt-header-cell'
                      role='columnheader'
                      aria-colindex={{slot.aria}}
                      aria-sort={{sortOf slot.column}}
                      data-column-id={{slot.column.id}}
                      data-pinned={{isPinned slot.pin}}
                      aria-label={{if
                        (or slot.headerSlot slot.headerEndBlock)
                        (this.headerLabelFor slot.column)
                      }}
                      tabindex={{this.tabIndexFor this.leafHeaderRow slot.aria}}
                      style={{slot.style}}
                      {{on 'click' (fn this.onHeaderClick slot.column)}}
                      {{on 'pointerdown' (fn this.onHeaderPointerDown slot.column)}}
                    >
                      <span class='lt-header-label'>
                        {{~#if slot.headerBlock~}}
                          {{~#let
                            (hash
                              column=slot.column
                              label=(this.headerLabelFor slot.column)
                              grid=this.headerApi
                            )
                            as |ctx|
                          ~}}
                            {{~#if (has-block 'columns')~}}
                              <PartMode
                                @target={{slot.column.id}}
                                @part='header'
                                @ctx={{ctx}}
                                as |g|
                              >{{yield g to='columns'}}</PartMode>
                            {{~else~}}
                              <PartMode
                                @target={{slot.column.id}}
                                @part='header'
                                @ctx={{ctx}}
                                as |g|
                              >{{yield g}}</PartMode>
                            {{~/if~}}
                          {{~/let~}}
                        {{~else if slot.headerLabel~}}
                          <slot.headerLabel
                            @column={{slot.column}}
                            @label={{this.headerLabelFor slot.column}}
                          />
                        {{~else~}}
                          {{this.headerLabelFor slot.column}}
                        {{~/if~}}
                      </span>
                      {{#if slot.headerSlot}}
                        <span class='lt-header-slot'><slot.headerSlot
                            @column={{slot.column}}
                            @grid={{this.headerApi}}
                          /></span>
                      {{else if slot.headerEndBlock}}
                        {{#let
                          (hash
                            column=slot.column
                            label=(this.headerLabelFor slot.column)
                            grid=this.headerApi
                          )
                          as |ctx|
                        }}
                          <span class='lt-header-slot'>
                            {{~#if (has-block 'columns')~}}
                              <PartMode
                                @target={{slot.column.id}}
                                @part='headerEnd'
                                @ctx={{ctx}}
                                as |g|
                              >{{yield g to='columns'}}</PartMode>
                            {{~else~}}
                              <PartMode
                                @target={{slot.column.id}}
                                @part='headerEnd'
                                @ctx={{ctx}}
                                as |g|
                              >{{yield g}}</PartMode>
                            {{~/if~}}
                          </span>
                        {{/let}}
                      {{/if}}
                      {{#if (this.canResize slot.column)}}
                        <div
                          class='lt-resize-handle'
                          role='separator'
                          aria-orientation='vertical'
                          aria-valuenow={{slot.size}}
                          aria-valuemin={{minSizeOf slot.column}}
                          aria-valuemax={{maxSizeOf slot.column}}
                          aria-label={{this.l.t
                            'grid.resizeColumn'
                            column=(this.headerLabelFor slot.column)
                          }}
                          tabindex='-1'
                          {{on 'pointerdown' (fn this.onResizeStart slot.column)}}
                          {{on 'keydown' (fn this.onResizeKey slot.column)}}
                          {{on 'click' this.stopClick}}
                          {{on 'dblclick' (fn this.onResizeDoubleClick slot.column)}}
                        ></div>
                      {{/if}}
                    </div>
                  {{/if}}
                {{/each}}
                {{#if this.layout.tail}}
                  <div class='lt-spacer' aria-hidden='true' style={{this.layout.tail}}></div>
                {{/if}}
              </div>
              {{#if @floatingFilter}}
                <div
                  class='lt-row lt-header-row lt-floating-row'
                  role='row'
                  aria-rowindex={{this.floatingRow}}
                  style={{this.rowWidthStyle}}
                >
                  {{#each this.layout.slots key='key' as |slot|}}
                    {{#if slot.rendered}}
                      {{#if slot.gap}}
                        <div class='lt-spacer' aria-hidden='true' style={{slot.gap}}></div>
                      {{/if}}
                      <div
                        class='lt-header-cell lt-floating-cell'
                        role='gridcell'
                        aria-colindex={{slot.aria}}
                        data-column-id={{slot.column.id}}
                        data-pinned={{isPinned slot.pin}}
                        tabindex={{this.tabIndexFor this.floatingRow slot.aria}}
                        style={{slot.style}}
                      >
                        <@floatingFilter @column={{slot.column}} @grid={{this.headerApi}} />
                      </div>
                    {{/if}}
                  {{/each}}
                  {{#if this.layout.tail}}
                    <div class='lt-spacer' aria-hidden='true' style={{this.layout.tail}}></div>
                  {{/if}}
                </div>
              {{/if}}
            </div>
            <div class='lt-body' role='rowgroup' style={{this.bodyStyle}}>
              {{#each this.slots key='@index' as |view index|}}
                {{#if view}}
                  {{#let
                    (asRowView view) (asSkeleton view) (asDetail view)
                    as |rowView skeleton detail|
                  }}
                    {{#if rowView}}
                      <LatticeRow @grid={{this.rowHost}} @view={{rowView}} @slot={{index}} />
                    {{else if detail}}
                      <DetailRow @grid={{this.rowHost}} @view={{detail}} @slot={{index}} />
                    {{else if skeleton}}
                      <SkeletonRow @grid={{this.rowHost}} @view={{skeleton}} @slot={{index}} />
                    {{/if}}
                  {{/let}}
                {{/if}}
              {{/each}}
            </div>
            {{#if this.rowModel.totalRow}}
              <div class='lt-footer' role='rowgroup' style={{this.footerStyle}}>
                <div
                  class='lt-row lt-total-row'
                  role='row'
                  aria-rowindex={{this.totalAriaRow}}
                  style={{this.rowWidthStyle}}
                >
                  {{#each this.layout.slots key='key' as |slot|}}
                    {{#if slot.rendered}}
                      {{#if slot.gap}}
                        <div class='lt-spacer' aria-hidden='true' style={{slot.gap}}></div>
                      {{/if}}
                      <div
                        class='lt-cell'
                        role='gridcell'
                        aria-colindex={{slot.aria}}
                        data-column-id={{slot.column.id}}
                        data-pinned={{isPinned slot.pin}}
                        style={{slot.style}}
                      >{{totalText this.rowModel.totalRow slot this.l}}</div>
                    {{/if}}
                  {{/each}}
                  {{#if this.layout.tail}}
                    <div class='lt-spacer' aria-hidden='true' style={{this.layout.tail}}></div>
                  {{/if}}
                </div>
              </div>
            {{/if}}
          </div>
        </div>
      </div>
      {{#if (has-block 'sideBar')}}
        <div class='lt-side-bar-region'>{{yield this.chromeApi to='sideBar'}}</div>
      {{/if}}
      {{#if this.overlayMessage}}
        <div
          class='lt-overlay-message'
          role='status'
          aria-label={{this.l.t 'grid.status'}}
        >{{this.overlayMessage}}</div>
      {{/if}}
      {{#if this.tooltip}}
        <div
          class='lt-tooltip'
          role='tooltip'
          id={{this.tooltipId}}
          style={{this.tooltip.style}}
        >{{this.tooltip.text}}</div>
      {{/if}}
      {{#if this.note}}
        <div
          class='lt-note'
          role='note'
          id={{this.noteId}}
          {{this.placeNote this.note this.tooltip}}
        >{{this.note.text}}</div>
      {{/if}}
      {{#if this.cellDescriptions.length}}
        <div class='lt-cell-descriptions' hidden>
          {{#each this.cellDescriptions as |description|}}
            <span id={{description.id}}>{{description.text}}</span>
          {{/each}}
        </div>
      {{/if}}
      <div
        class='lt-live'
        role='status'
        aria-label={{this.l.t 'grid.messages'}}
        style={{LIVE_STYLE}}
      >
        <span data-live='message'>{{this.liveMessage}}</span>
        <span data-live='edit'>{{@editing.message}}</span>
        <span data-live='count'>{{this.countMessage}}</span>
      </div>
      {{! The keys of the editor do not reach role=grid: the overlay is outside it. }}
      <div
        class='lt-overlay'
        {{on 'keydown' this.onEditorEscape capture=true}}
        {{on 'keydown' this.onEditorKeyDown}}
        {{on 'focusout' this.onEditorFocusOut}}
      >
        {{yield
          (hash
            table=this.table
            target=this.contextTarget
            selection=this.selection
            close=this.closeMenu
            copyText=this.copyText
            pasteText=this.pasteText
          )
          to='contextMenu'
        }}
        {{#if @editing}}
          {{#if @editing.active}}
            <div
              class='lt-editor'
              data-lt-edit-state={{@editing.state}}
              data-lt-edit-mode={{this.editMode}}
              {{this.placeEditor this.editPosition}}
            >
              {{#if (editorBlockOf @editing.active.column)}}
                {{#let
                  (hash
                    cell=@editing.active
                    id=this.editorId
                    label=(this.headerLabelFor @editing.active.column)
                    value=@editing.draft
                    onChange=@editing.setDraft
                    invalid=this.editInvalid
                  )
                  as |ctx|
                }}
                  {{#if (has-block 'columns')}}
                    <PartMode
                      @target={{@editing.active.column.id}}
                      @part='editor'
                      @ctx={{ctx}}
                      as |g|
                    >{{yield g to='columns'}}</PartMode>
                  {{else}}
                    <PartMode
                      @target={{@editing.active.column.id}}
                      @part='editor'
                      @ctx={{ctx}}
                      as |g|
                    >{{yield g}}</PartMode>
                  {{/if}}
                {{/let}}
              {{else}}
                <@editing.Editor
                  @cell={{@editing.active}}
                  @id={{this.editorId}}
                  @label={{this.headerLabelFor @editing.active.column}}
                  @value={{@editing.draft}}
                  @onChange={{@editing.setDraft}}
                  @invalid={{this.editInvalid}}
                />
              {{/if}}
              {{#each @editing.errors as |error|}}
                <div class='lt-editor-error' role='alert'>{{error}}</div>
              {{/each}}
            </div>
          {{/if}}
          {{#let @editing.RowEditor @editing.activeRow as |RowEditor row|}}
            {{#if RowEditor}}
              {{#if row}}
                <div
                  class='lt-row-editor'
                  role='group'
                  aria-label={{this.l.t 'grid.editRow' row=this.editRowNumber}}
                  data-lt-edit-state={{@editing.state}}
                  {{this.placeRowEditor this.editPosition}}
                >
                  <RowEditor
                    @row={{row}}
                    @fields={{this.rowEditFields}}
                    @values={{this.rowDraft}}
                    @onChange={{this.setRowValue}}
                  />
                  {{#each @editing.errors as |error|}}
                    <div class='lt-editor-error' role='alert'>{{error}}</div>
                  {{/each}}
                </div>
              {{/if}}
            {{/if}}
          {{/let}}
        {{/if}}
      </div>
    </div>
    {{#if (has-block 'statusBar')}}
      <div class='lt-status-bar-region'>{{yield this.chromeApi to='statusBar'}}</div>
    {{/if}}
    {{~! The template form: the <:cell> blocks render into the anchors of their cells. ~}}
    {{~#if this.hasBlockCells~}}
      {{~#if (has-block 'columns')~}}
        <PortalMode @host={{this}} as |g|>{{yield g to='columns'}}</PortalMode>
      {{~else~}}
        <PortalMode @host={{this}} as |g|>{{yield g}}</PortalMode>
      {{~/if~}}
    {{~/if~}}
  </template>

  get rowDraft() {
    return this.args.editing?.rowDraft ?? {}
  }

  setRowValue = (columnId: string, value: unknown) =>
    this.args.editing?.setRowValue?.(columnId, value)

  get rangeStart() {
    return this.range[0]
  }

  get rangeEnd() {
    return this.range[1]
  }

  /** All rows plus the header rows, or -1 when the row model does not know the count (ARIA). */
  get ariaRowCount() {
    const model = this.rowModel
    if (model && model.rowCount === null) return -1
    return this.rowCount + this.headerRowCount + (model?.totalRow ? 1 : 0)
  }

  get footerHeight() {
    return this.rowModel?.totalRow ? this.rowHeight : 0
  }

  /** The grand total row is after the last row. */
  get totalAriaRow() {
    return this.headerRowCount + this.rowCount + 1
  }

  /** The total row stays at the bottom of the view while the rows scroll. */
  get footerStyle() {
    return htmlSafe(
      `position: sticky; inset-block-end: 0; z-index: 2; inline-size: ${px(this.totalWidth)}`,
    )
  }

  get role() {
    return this.rowModel?.tree || this.clientTree ? 'treegrid' : 'grid'
  }

  get overscan() {
    return this.args.overscan ?? DEFAULT_OVERSCAN
  }

  /** The row height when `@rowHeight` is given, and the flex size beside a side bar. */
  gridStyle = (split: boolean) => {
    const height = this.args.rowHeight
    const style =
      (is.number(height) ? `--lt-row-height: ${px(height)}; ` : '') +
      (split ? 'flex: 1 1 auto; min-inline-size: 0' : '')
    return style === '' ? undefined : htmlSafe(style)
  }
}
