// Spike S4 (docs/prd/2026-12-01-lattice-plan/index.html section 11): pinned columns with `position: sticky` in one scroll
// container, column virtualization, RTL through logical properties, and a sticky group row.
// Throwaway code, see docs/adr/0004-pinned-columns-rtl/index.html.
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { htmlSafe } from '@ember/template'

export const COL_W = 100
export const VIEW_W = 600
export const START_PINNED = 2
export const MIDDLE = 40
export const END_PINNED = 1
export const COL_COUNT = START_PINNED + MIDDLE + END_PINNED
export const ROW_COUNT = 100
const OVERSCAN = 1

// Column indexes are 1-based, as aria-colindex.
const START_COLS = Array.from({ length: START_PINNED }, (_, i) => i + 1)
const END_COLS = Array.from({ length: END_PINNED }, (_, i) => START_PINNED + MIDDLE + i + 1)
// Data rows start at aria-rowindex 3: the header row is 1 and the group row is 2.
const DATA_ROWS = Array.from({ length: ROW_COUNT }, (_, i) => i + 3)
const ARIA_ROW_COUNT = ROW_COUNT + 2

const pinStart = (col: number) => htmlSafe(`inset-inline-start: ${(col - 1) * COL_W}px`)
const pinEnd = (col: number) => htmlSafe(`inset-inline-end: ${(COL_COUNT - col) * COL_W}px`)
const size = (px: number) => htmlSafe(`inline-size: ${px}px`)
const focusable = (row: number, col: number) => (row === 3 && col === 1 ? 0 : -1)

export default class PinnedGrid extends Component<{ Args: { dir: 'ltr' | 'rtl' } }> {
  @tracked scrollX = 0

  // In RTL, scrollLeft is 0 at the inline start and goes negative. The range uses the distance.
  onScroll = (e: Event) => {
    const x = Math.abs((e.currentTarget as HTMLElement).scrollLeft)
    if (x !== this.scrollX) this.scrollX = x
  }

  /** The 0-based middle columns in view, plus overscan. */
  get range() {
    const first = Math.max(0, Math.floor(this.scrollX / COL_W) - OVERSCAN)
    const viewMiddle = VIEW_W - (START_PINNED + END_PINNED) * COL_W
    const last = Math.min(MIDDLE - 1, Math.ceil((this.scrollX + viewMiddle) / COL_W) - 1 + OVERSCAN)
    return { first, last }
  }
  get middleCols() {
    const { first, last } = this.range
    return Array.from({ length: last - first + 1 }, (_, i) => START_PINNED + first + i + 1)
  }
  get spacerBefore() {
    return size(this.range.first * COL_W)
  }
  get spacerAfter() {
    return size((MIDDLE - 1 - this.range.last) * COL_W)
  }

  <template>
    <style>
      @layer lattice {
        :where(.s4-scroller) {
          --s4-row-height: 32px;
          --s4-pinned-shadow: 0 0 0 1px GrayText;
          overflow: auto;
          block-size: 300px;
          inline-size: 600px;
          scrollbar-width: none;
        }
        :where(.s4-scroller .s4-grid) {
          inline-size: 4300px;
        }
        :where(.s4-scroller .s4-row) {
          display: flex;
          block-size: var(--s4-row-height);
          inline-size: 4300px;
        }
        :where(.s4-scroller .s4-header) {
          position: sticky;
          inset-block-start: 0;
          z-index: 2;
          background: Canvas;
        }
        :where(.s4-scroller .s4-group) {
          position: sticky;
          inset-block-start: var(--s4-row-height);
          z-index: 2;
          background: Canvas;
        }
        :where(.s4-scroller .s4-cell) {
          flex: none;
          inline-size: 100px;
          background: Canvas;
        }
        :where(.s4-scroller .s4-pinned) {
          position: sticky;
          z-index: 1;
          box-shadow: var(--s4-pinned-shadow);
        }
        :where(.s4-scroller .s4-spacer) {
          flex: none;
        }
        :where(.s4-scroller .s4-group-cell) {
          flex: none;
          inline-size: 100%;
        }
        :where(.s4-scroller .s4-group-label) {
          display: inline-block;
          position: sticky;
          inset-inline-start: 0;
        }
      }
    </style>
    <div class="s4-scroller" dir={{@dir}} {{on "scroll" this.onScroll}}>
      <div
        role="grid"
        class="s4-grid"
        aria-label="Spike S4 grid"
        aria-rowcount={{ARIA_ROW_COUNT}}
        aria-colcount={{COL_COUNT}}
      >
        <div role="row" class="s4-row s4-header" aria-rowindex="1">
          {{#each START_COLS as |col|}}
            <div
              role="columnheader"
              class="s4-cell s4-pinned"
              aria-colindex={{col}}
              style={{pinStart col}}
            >
              Pinned
              {{col}}
            </div>
          {{/each}}
          <div class="s4-spacer" style={{this.spacerBefore}}></div>
          {{#each this.middleCols key="@identity" as |col|}}
            <div role="columnheader" class="s4-cell" aria-colindex={{col}}>Column {{col}}</div>
          {{/each}}
          <div class="s4-spacer" style={{this.spacerAfter}}></div>
          {{#each END_COLS as |col|}}
            <div
              role="columnheader"
              class="s4-cell s4-pinned"
              aria-colindex={{col}}
              style={{pinEnd col}}
            >
              End
              {{col}}
            </div>
          {{/each}}
        </div>
        <div role="row" class="s4-row s4-group" aria-rowindex="2">
          <div role="gridcell" class="s4-group-cell" aria-colindex="1" aria-colspan={{COL_COUNT}}>
            <span class="s4-group-label">Group A</span>
          </div>
        </div>
        {{#each DATA_ROWS as |row|}}
          <div role="row" class="s4-row" aria-rowindex={{row}}>
            {{#each START_COLS as |col|}}
              <div
                role="gridcell"
                class="s4-cell s4-pinned"
                aria-colindex={{col}}
                {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
                tabindex={{focusable row col}}
                style={{pinStart col}}
              >{{row}}:{{col}}</div>
            {{/each}}
            <div class="s4-spacer" style={{this.spacerBefore}}></div>
            {{#each this.middleCols key="@identity" as |col|}}
              <div
                role="gridcell"
                class="s4-cell"
                aria-colindex={{col}}
                tabindex="-1"
              >{{row}}:{{col}}</div>
            {{/each}}
            <div class="s4-spacer" style={{this.spacerAfter}}></div>
            {{#each END_COLS as |col|}}
              <div
                role="gridcell"
                class="s4-cell s4-pinned"
                aria-colindex={{col}}
                tabindex="-1"
                style={{pinEnd col}}
              >{{row}}:{{col}}</div>
            {{/each}}
          </div>
        {{/each}}
      </div>
    </div>
  </template>
}
