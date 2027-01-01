// Spike S2 (docs/prd/2026-12-01-lattice-plan/index.html section 11): row recycling. Throwaway code, see docs/adr/0002-row-recycling/index.html.
// shortcut: a fixed-row-height virtualizer of its own, until @ember-lattice/virtual is ported.
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { array } from '@ember/helper'
import { htmlSafe } from '@ember/template'
import { modifier } from 'ember-modifier'
import type { TOC } from '@ember/component/template-only'
import { Form } from '@ember-formwright/ember'

export const ROW_H = 32
export const COL_W = 100
export const VIEW_H = 400
export const ROW_COUNT = 100_000
export const COL_COUNT = 20
/** A "full" cell: a component with its own @tracked state. */
export const FULL_COL = 1
/** A "cheap" cell that keeps its state in `cell.state`. */
export const STORE_COL = 2

/**
 * - `slots`: (A) a fixed pool of row slots, keyed by slot index.
 * - `keyed`: (B) rows keyed by row ID, with overscan.
 * - `hybrid`: the plan's fix: slots, full cells keyed by row ID, `cell.state`, and a held
 *   layer for the focused row and the edited row, with the editor in an overlay.
 */
export type Mode = 'slots' | 'keyed' | 'hybrid'

const SLOT_OVERSCAN = 2
const KEYED_OVERSCAN = 10
const VISIBLE = Math.ceil(VIEW_H / ROW_H) + 1
const POOL = VISIBLE + SLOT_OVERSCAN

export interface Row {
  id: string
  index: number
}
const ROWS: Row[] = Array.from({ length: ROW_COUNT }, (_, index) => ({ id: `r${index}`, index }))
const COLUMNS = Array.from({ length: COL_COUNT }, (_, index) => index)

class CellState {
  @tracked expanded = false
  toggle = () => (this.expanded = !this.expanded)
}

/** `cell.state`: cell state keyed by row ID and column ID, so it does not follow a slot. */
export class CellStateStore {
  #states = new Map<string, CellState>()
  for = (rowId: string, col: number): CellState => {
    const key = `${rowId}:${col}`
    let state = this.#states.get(key)
    if (!state) this.#states.set(key, (state = new CellState()))
    return state
  }
}

export interface Draft {
  value: string
}

/** The stand-in for the edit machine: it owns the Formwright draft, not the cell. */
export class EditStore {
  @tracked cell: { row: number; col: number } | null = null
  @tracked draft: Draft = { value: '' }
}

const cellValue = (row: Row, col: number) => `${row.index}:${col}`
const ariaIndex = (n: number) => n + 1
const isCol = (col: number, which: number) => col === which
const rowStyle = (row: Row) => htmlSafe(`transform: translateY(${row.index * ROW_H}px)`)

class ExpandCell extends Component<{ Args: { row: Row } }> {
  @tracked expanded = false
  toggle = () => (this.expanded = !this.expanded)
  <template>
    <button
      type="button"
      aria-expanded={{if this.expanded "true" "false"}}
      {{on "click" this.toggle}}
    >
      {{if this.expanded "Less" "More"}}
    </button>
  </template>
}

const StoreCell = <template>
  <button
    type="button"
    aria-expanded={{if @state.expanded "true" "false"}}
    {{on "click" @state.toggle}}
  >{{if @state.expanded "Less" "More"}}</button>
</template> satisfies TOC<{
  Args: { state: CellState }
}>

// Formwright `<Form>` and `<Field>` on the draft. resetOnDestroy is off: the draft is not the form's.
class Editor extends Component<{ Args: { edits: EditStore } }> {
  focusInput = modifier((el: HTMLElement) => el.querySelector('input')?.focus())
  <template>
    <div class="s2-editor" {{this.focusInput}}>
      <Form @model={{@edits.draft}} @resetOnDestroy={{false}} as |f|>
        <f.Field @for="value" @label="Cell value" />
      </Form>
    </div>
  </template>
}

class SpikeRow extends Component<{ Args: { row: Row; grid: SpikeGrid; held?: boolean } }> {
  // A row that moves into the held layer gets a new element: give the focus back to its cell.
  refocus = modifier((el: HTMLElement) => {
    const f = this.args.grid.focused
    if (!this.args.held || !f || f.row !== this.args.row.index) return
    const active = document.activeElement
    if (active && active !== document.body && !this.args.grid.contains(active)) return
    el.querySelector<HTMLElement>(`[aria-colindex="${f.col + 1}"]`)?.focus()
  })

  <template>
    <div
      role="row"
      class="lt-row"
      aria-rowindex={{ariaIndex @row.index}}
      data-row-id={{@row.id}}
      data-row-index={{@row.index}}
      style={{rowStyle @row}}
      {{this.refocus}}
    >
      {{#each COLUMNS key="@index" as |col|}}
        <div
          role="gridcell"
          class="lt-cell"
          aria-colindex={{ariaIndex col}}
          data-col={{col}}
          {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
          tabindex={{@grid.tabIndexFor @row col}}
        >
          {{#if (@grid.inCellEditor @row col)}}
            <Editor @edits={{@grid.edits}} />
          {{else if (isCol col FULL_COL)}}
            {{#if @grid.keyFullCells}}
              {{#each (array @row) key="id" as |r|}}<ExpandCell @row={{r}} />{{/each}}
            {{else}}
              <ExpandCell @row={{@row}} />
            {{/if}}
          {{else if (isCol col STORE_COL)}}
            <StoreCell @state={{@grid.stateFor @row col}} />
          {{else}}
            {{cellValue @row col}}
          {{/if}}
        </div>
      {{/each}}
    </div>
  </template>
}

export default class SpikeGrid extends Component<{ Args: { mode: Mode; edits?: EditStore } }> {
  @tracked scrollTop = 0
  @tracked focused: { row: number; col: number } | null = null
  cellState = new CellStateStore()
  edits = this.args.edits ?? new EditStore()
  gridEl?: HTMLElement

  get hybrid() {
    return this.args.mode === 'hybrid'
  }
  get keyed() {
    return this.args.mode === 'keyed'
  }
  get keyFullCells() {
    return this.hybrid
  }
  get start() {
    return Math.floor(this.scrollTop / ROW_H)
  }

  /** The range extractor holds back the focused row and the edited row (hybrid only). */
  get held(): Set<number> {
    if (!this.hybrid) return new Set()
    const held = new Set<number>()
    if (this.focused) held.add(this.focused.row)
    if (this.edits.cell) held.add(this.edits.cell.row)
    return held
  }
  get heldRows(): Row[] {
    return [...this.held].sort((a, b) => a - b).map(i => ROWS[i]!)
  }

  /** Slot `s` shows the row `r` in range with `r % POOL === s`. */
  get slots(): (Row | null)[] {
    const { start, held } = this
    return Array.from({ length: POOL }, (_, s) => {
      const r = start + ((s - (start % POOL) + POOL) % POOL)
      return r < ROW_COUNT && !held.has(r) ? ROWS[r]! : null
    })
  }

  get keyedRows(): Row[] {
    const from = Math.max(0, this.start - KEYED_OVERSCAN)
    return ROWS.slice(from, Math.min(ROW_COUNT, this.start + VISIBLE + KEYED_OVERSCAN))
  }

  get overlayStyle() {
    const c = this.edits.cell
    return htmlSafe(c ? `top: ${c.row * ROW_H}px; inset-inline-start: ${c.col * COL_W}px` : '')
  }
  get showOverlay() {
    return this.hybrid && this.edits.cell !== null
  }

  contains = (el: Element) => this.gridEl?.contains(el) ?? false
  stateFor = (row: Row, col: number) => this.cellState.for(row.id, col)
  tabIndexFor = (row: Row, col: number) => {
    const f = this.focused ?? { row: 0, col: 0 }
    return f.row === row.index && f.col === col ? 0 : -1
  }
  inCellEditor = (row: Row, col: number) => {
    const c = this.edits.cell
    return !this.hybrid && c !== null && c.row === row.index && c.col === col
  }

  captureGrid = modifier((el: HTMLElement) => {
    this.gridEl = el
  })
  onScroll = (e: Event) => {
    const top = (e.currentTarget as HTMLElement).scrollTop
    if (top !== this.scrollTop) this.scrollTop = top
  }
  onFocusIn = (e: FocusEvent) => {
    const cell = e.target as HTMLElement
    if (cell.getAttribute('role') !== 'gridcell') return
    const row = Number(cell.closest<HTMLElement>('[role="row"]')?.dataset['rowIndex'])
    const col = Number(cell.dataset['col'])
    if (this.focused?.row !== row || this.focused.col !== col) this.focused = { row, col }
  }
  onKeyDown = (e: KeyboardEvent) => {
    if ((e.key !== 'Enter' && e.key !== 'F2') || !this.focused || this.edits.cell) return
    const { row, col } = this.focused
    this.edits.draft = { value: cellValue(ROWS[row]!, col) }
    this.edits.cell = { row, col }
  }

  <template>
    <style>
      @layer lattice {
        :where(.s2-scroller) {
          --lt-row-height: 32px;
          position: relative;
          overflow: auto;
          block-size: 400px;
          inline-size: 600px;
        }
        :where(.s2-scroller .lt-grid) {
          position: relative;
          block-size: 3200000px;
          inline-size: 2000px;
        }
        :where(.s2-scroller .lt-row) {
          position: absolute;
          inset-block-start: 0;
          display: flex;
          block-size: var(--lt-row-height);
          inline-size: 2000px;
        }
        :where(.s2-scroller .lt-cell) {
          flex: none;
          inline-size: 100px;
          overflow: hidden;
        }
        :where(.s2-overlay) {
          position: absolute;
          z-index: 3;
          inline-size: 200px;
          background: Canvas;
        }
      }
    </style>
    <div class="s2-scroller" {{on "scroll" this.onScroll}}>
      <div
        role="grid"
        class="lt-grid"
        aria-label="Spike S2 grid"
        aria-rowcount={{ROW_COUNT}}
        aria-colcount={{COL_COUNT}}
        {{this.captureGrid}}
        {{on "focusin" this.onFocusIn}}
        {{on "keydown" this.onKeyDown}}
      >
        {{#if this.keyed}}
          {{#each this.keyedRows key="id" as |row|}}
            <SpikeRow @row={{row}} @grid={{this}} />
          {{/each}}
        {{else}}
          {{#each this.slots key="@index" as |row|}}
            {{#if row}}<SpikeRow @row={{row}} @grid={{this}} />{{/if}}
          {{/each}}
          {{#each this.heldRows key="id" as |row|}}
            <SpikeRow @row={{row}} @grid={{this}} @held={{true}} />
          {{/each}}
        {{/if}}
      </div>
      {{#if this.showOverlay}}
        <div class="s2-overlay" style={{this.overlayStyle}}>
          <Editor @edits={{this.edits}} />
        </div>
      {{/if}}
    </div>
  </template>
}
