// The elements of LatticeGrid: the grid root with `role=grid`, the side bar and the overlay, and
// the regions around it. The class of the grid gives its blocks to the frame.
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import { htmlSafe } from '@ember/template'
import type { TOC } from '@ember/component/template-only'
import { VirtualScroll } from '@ember-lattice/virtual'
import { DeclareMode, PortalMode } from './columns/declarations.gts'
import type { GridColumns } from './columns/declarations.gts'
import { FloatingFilterRow, GroupHeaderRow, LeafHeaderRow } from './header.gts'
import type LatticeGrid from './lattice-grid.gts'
import { GridMessages, GridOverlay } from './overlay.gts'
import { GridBody, TotalRow } from './rows.gts'
import type { GridChromeApi, GridContextMenuApi } from './types.ts'

/** With a side bar, the root puts the grid and the side bar in one line. */
const SPLIT_STYLE = htmlSafe('display: flex; align-items: stretch')

/** The scroller: the header rows, the body and the total row. */
const GridScroller: TOC<{
  Args: { grid: LatticeGrid }
  Blocks: { default: [GridColumns<never>] }
}> = <template>
  <div
    class='lt-scroller'
    {{@grid.setup}}
    {{VirtualScroll @grid.rowState}}
    {{VirtualScroll @grid.colState}}
    {{@grid.syncRows
      @grid.rowCount
      @grid.rowHeight
      @grid.overscan
      @grid.headerHeight
      @grid.footerHeight
      @grid.pinnedTopHeight
      @grid.pinnedBottomHeight
      @grid.measured
      @grid.display
      @grid.rowSizes
    }}
    {{@grid.syncModel @grid.rowModel @grid.rangeStart @grid.rangeEnd @grid.rowModel.queryKey}}
    {{@grid.syncAligned @grid.args.aligned (if @grid.args.aligned @grid.alignedKey)}}
    {{@grid.syncAutoColumns @grid.wantsAutoColumns}}
    {{@grid.syncCols
      @grid.columns.centerSizes
      @grid.columns.startWidth
      @grid.columns.endWidth
      @grid.rtl
      @grid.args.table
    }}
  >
    <div class='lt-sizer' style={{@grid.sizerStyle}}>
      {{! eslint-disable-next-line ember/template-require-context-role -- GridSurface is the grid. }}
      <div class='lt-header' role='rowgroup'>
        {{#each @grid.groupRows key='key' as |group|}}
          <GroupHeaderRow @grid={{@grid}} @aria={{group.aria}} @cells={{group.cells}} />
        {{/each}}
        <LeafHeaderRow @grid={{@grid}} as |g|>{{yield g}}</LeafHeaderRow>
        {{#if @grid.args.floatingFilter}}
          <FloatingFilterRow @grid={{@grid}} @filter={{@grid.args.floatingFilter}} />
        {{/if}}
      </div>
      <GridBody @grid={{@grid}} />
      {{#if @grid.rowModel.totalRow}}
        <TotalRow @grid={{@grid}} @row={{@grid.rowModel.totalRow}} />
      {{/if}}
    </div>
  </div>
</template>

/** The element with `role=grid`. */
const GridSurface: TOC<{
  Element: HTMLDivElement
  Args: { grid: LatticeGrid; sideBar: boolean; contextMenu: boolean }
  Blocks: { default: [GridColumns<never>] }
}> = <template>
  {{! eslint-disable-next-line ember/template-no-invalid-interactive -- The role is grid or treegrid. The handlers are of its cells. }}
  <div
    class='lt-grid'
    role={{@grid.role}}
    aria-label={{@grid.args.label}}
    aria-rowcount={{@grid.ariaRowCount}}
    aria-colcount={{@grid.colCount}}
    aria-multiselectable={{if @grid.multiselectable 'true'}}
    aria-busy={{if @grid.args.loading 'true'}}
    data-lt-density={{@grid.density}}
    data-lt-borders='rows'
    style={{@grid.gridStyle @sideBar}}
    ...attributes
    {{on 'focusin' @grid.onFocusIn}}
    {{on 'keydown' @grid.onKeyDown}}
    {{on 'dblclick' @grid.onDoubleClick}}
    {{on 'click' @grid.onClick}}
    {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A range starts when the pointer goes down. }}
    {{on 'mousedown' @grid.onMouseDown}}
    {{on 'mouseover' @grid.onMouseOver}}
    {{on 'mouseout' @grid.onMouseOut}}
    {{on 'focusout' @grid.onFocusOut}}
    {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A drag starts when the pointer goes down. }}
    {{on 'pointerdown' @grid.onPointerDown}}
    {{on 'copy' @grid.onCopy}}
    {{on 'cut' @grid.onCut}}
    {{on 'paste' @grid.onPaste}}
    {{on 'contextmenu' (fn @grid.onContextMenu @contextMenu)}}
    {{@grid.noteMenuBlock @contextMenu}}
  >
    <GridScroller @grid={{@grid}} as |g|>{{yield g}}</GridScroller>
  </div>
</template>

/** The blocks that the app gives to the grid. `declarations`: the template form. */
export interface GivenBlocks {
  declarations: boolean
  toolbar: boolean
  statusBar: boolean
  sideBar: boolean
  contextMenu: boolean
}

export const GridFrame: TOC<{
  Element: HTMLDivElement
  Args: { grid: LatticeGrid; given: GivenBlocks }
  Blocks: {
    declarations: [GridColumns<never>]
    toolbar: [GridChromeApi]
    statusBar: [GridChromeApi]
    sideBar: [GridChromeApi]
    contextMenu: [GridContextMenuApi]
  }
}> = <template>
  {{~! The template form (ADR 0028): the declarations render first, and render no element. ~}}
  {{~#if @given.declarations~}}
    <DeclareMode @registry={{@grid.registry}} @locale={{@grid.l}} as |g|>{{yield
        g
        to='declarations'
      }}</DeclareMode>
  {{~/if~}}
  {{#if @given.toolbar}}
    <div class='lt-toolbar-region'>{{yield @grid.chromeApi to='toolbar'}}</div>
  {{/if}}
  <div
    class='lt-grid-root'
    dir={{@grid.dir}}
    style={{if @given.sideBar SPLIT_STYLE}}
    {{@grid.saveOnOutsidePress @grid.args.stopEditingWhenCellsLoseFocus}}
  >
    <GridSurface
      @grid={{@grid}}
      @sideBar={{@given.sideBar}}
      @contextMenu={{@given.contextMenu}}
      ...attributes
      as |g|
    >{{yield g to='declarations'}}</GridSurface>
    {{#if @given.sideBar}}
      <div class='lt-side-bar-region'>{{yield @grid.chromeApi to='sideBar'}}</div>
    {{/if}}
    <GridMessages @grid={{@grid}} />
    <GridOverlay @grid={{@grid}} @editing={{@grid.args.editing}}>
      <:default as |g|>{{yield g to='declarations'}}</:default>
      <:contextMenu as |menu|>{{yield menu to='contextMenu'}}</:contextMenu>
    </GridOverlay>
  </div>
  {{#if @given.statusBar}}
    <div class='lt-status-bar-region'>{{yield @grid.chromeApi to='statusBar'}}</div>
  {{/if}}
  {{~! The template form: the <:cell> blocks render into the anchors of their cells. ~}}
  {{~#if @grid.hasBlockCells~}}
    <PortalMode @host={{@grid}} as |g|>{{yield g to='declarations'}}</PortalMode>
  {{~/if~}}
</template>
