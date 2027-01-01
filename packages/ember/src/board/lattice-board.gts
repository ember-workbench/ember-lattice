// LatticeBoard: the Board surface (docs/prd/2026-12-01-m3-list-board-contract/index.html, section 2). Each lane is a
// LatticeList listbox. A move is an edit: the board calls @onMove and does not change @items.
// While the move promise is in progress, the card shows its new place (an override).
//
// Two forms give the lanes. The engine form gives `@lanes` and `@laneLabel`, and the block is the
// content of a card. The template form (ADR 0028, FR-10) has no `@lanes`: the block declares the
// lanes with `<b.Lane>` and the card content with `<b.Card>` (`./declarations.gts`).
//
// `@swimlanes` adds a second dimension (ADR 0034): one row for each swimlane, and in each row one
// cell for each lane. A cell is a lane list. With no `@swimlanes`, the DOM has no row element.
//
// `@dropPlace='gap'` (ADR 0036) shows the drop place of a pointer drag as a gap between the
// cards, not as a line. The board gives state hooks (attributes and custom properties) for the
// phases of a drag. It sets no transition and no animation: the motion is in the CSS of the app.
import Component from '@glimmer/component'
import { cached, tracked } from '@glimmer/tracking'
import { assert } from '@ember/debug'
import { on } from '@ember/modifier'
import { registerDestructor } from '@ember/destroyable'
import type Owner from '@ember/owner'
import { getOwner } from '@ember/owner'
import { guidFor } from '@ember/object/internals'
import { htmlSafe } from '@ember/template'
import type { SafeString } from '@ember/template'
import type { TOC } from '@ember/component/template-only'
import { modifier } from 'ember-modifier'
import { waitForPromise } from '@ember/test-waiters'
import is from '@sindresorhus/is'
import { latticeLocale } from '@ember-lattice/core'
import type { LatticeLocale, LatticeLocaleTextOverride } from '@ember-lattice/core'
import { isRTL } from '@ember-joinery/primitives/direction'
import { visuallyHidden } from '@ember-joinery/primitives/visually-hidden'
import { capturePointer, releasePointer } from '../pointer.ts'
import { gapAt, indexAt, isOver, laneBoxes, lineAt } from './drop-place.ts'
import type { OpenGap } from './drop-place.ts'
import LatticeList from '../list/lattice-list.gts'
import { CardMode, DeclareMode, HeaderMode, laneRegistry } from './declarations.gts'
import type { BoardDeclarations, BoardLaneHeaderBlock, DeclaredLane } from './declarations.gts'

/**
 * What the default block gets: in the engine form (with `@lanes`), an item; in the template form
 * (no `@lanes`), the declarations.
 */
export type LatticeBoardBlock<T, K, L> = [L] extends [undefined] ? BoardDeclarations<T, K> : T

/**
 * `L` is the type of `@lanes`: `undefined` in the template form. Glint infers it from the args,
 * so the block gets the type of its form.
 */
export interface LatticeBoardSignature<
  T,
  K,
  L extends ReadonlyArray<unknown> | undefined = ReadonlyArray<K>,
  S = unknown,
> {
  Element: HTMLDivElement
  Args: {
    /** All the items of the board. */
    items: ReadonlyArray<T>
    /** The accessible name of the board. */
    label: string
    /** The ID of an item. Default: the `id` key of the item, as text. */
    getItemId?: (item: T) => string
    /**
     * The engine form: the lane keys, in order. With `@lanes`, the block is the content of each
     * card. With no `@lanes`, the block declares the lanes (`<b.Lane>`) and the card (`<b.Card>`).
     */
    lanes?: L & ReadonlyArray<K>
    /** The lane key of an item. */
    laneOf: (item: T) => K
    /** The engine form: the label of a lane. Default: the lane key as text. */
    laneLabel?: (lane: K) => string
    /**
     * The swimlane keys, in order: a second dimension of lanes. Each swimlane is a row, with one
     * cell for each lane. Give `@swimlaneOf` too.
     */
    swimlanes?: ReadonlyArray<S>
    /** The swimlane key of an item. Required with `@swimlanes`. */
    swimlaneOf?: (item: T) => S
    /** The label of a swimlane. Default: the swimlane key as text. */
    swimlaneLabel?: (swimlane: S) => string
    /**
     * Called when the user drops a card. `toIndex` is the index in `toLane` after the move.
     * With `@swimlanes`, `toSwimlane` and `fromSwimlane` give the swimlanes; else they are
     * undefined. Return a promise: the card shows the new place until it settles, and goes back
     * on reject.
     */
    onMove?: (
      item: T,
      toLane: K,
      toIndex: number,
      fromLane: K,
      toSwimlane: S | undefined,
      fromSwimlane: S | undefined,
    ) => unknown
    /** The estimated card height in px, before the lane measures a card. */
    estimateSize?: number
    /** The name of a card in the announcements. The default is the text of the card. */
    cardLabel?: (item: T) => string
    /** The heading level of the lane titles, one more than the heading above the board. Default 3. */
    headingLevel?: number
    /** Locale text that replaces the owner text and the English defaults for this board (ADR 0024). */
    localeText?: LatticeLocaleTextOverride
    /**
     * How a pointer drag shows the drop place (ADR 0036). `'line'` (the default): a line between
     * two cards. `'gap'`: the source card leaves the flow of its lane, the cards move to open a
     * gap of the height of the dragged card, and `.lt-board-drop-slot` is at the gap.
     */
    dropPlace?: 'line' | 'gap'
  }
  Blocks: {
    /**
     * The engine form (`@lanes`): the content of a card, for each item. The template form (no
     * `@lanes`): the declarations, `<b.Lane>` for each lane and `<b.Card>` for the card content.
     */
    default: [LatticeBoardBlock<T, K, L>]
  }
}

/** A cell: a lane in a swimlane. With no `@swimlanes`, the swimlane is undefined. */
interface Cell<K> {
  lane: K
  swimlane: unknown
}

interface Place<K> extends Cell<K> {
  index: number
}

/** A card that the keyboard has picked up. */
interface Held<T, K> {
  id: string
  item: T
  name: string
  from: Place<K>
}

/** A box in px: `left` and `top` from the start corner of the element that holds it. */
interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** A pointer drag after the threshold. Positions are in board px (CSS px of the board). */
interface Drag<T, K> extends Held<T, K> {
  to: Place<K> | null
  line: number
  x: number
  y: number
  width: number
  /** The horizontal speed of the pointer, from -1 to 1. It is 0 when the pointer stops. */
  tilt: number
  /** With the gap: the box of the slot in the lane of the drop place. */
  slot: Box | null
  /** The place of the preview after the put-down: the slot, or the drop line. */
  rest: { x: number; y: number } | null
}

/**
 * The phase of a pointer drag: one value. `pressed`: a press on a card that is not a drag yet.
 * `dragging`: the preview follows the pointer. `dropping`: the put-down, after pointerup with a
 * drop place and before the commit.
 */
type Pointer<T, K> =
  { phase: 'idle' } | { phase: 'pressed' } | ({ phase: 'dragging' | 'dropping' } & Drag<T, K>)

/** The drop place of a drag. It changes only when the place changes, not on each pointer move. */
interface Drop<K> {
  id: string
  to: Place<K> | null
  /** The height in px that the dragged card takes in its lane. */
  size: number
}

/** Where the pointer holds the card, in board px. */
interface Grab {
  /** From the start corner of the preview to the pointer. */
  x: number
  y: number
  width: number
  height: number
  /** The height that the card takes in its lane: the height of its option. */
  size: number
  /** From the box of the option to the box of the preview. */
  inset: { left: number; top: number; right: number }
}

interface Point {
  x: number
  y: number
}

/** The card in a drag (null before the threshold) and the place where the pointer holds it. */
interface Hold<T, K> {
  card: Held<T, K> | null
  grab: Grab
}

/** What a drag shows for its drop place. */
type Target<K> = Pick<Drag<unknown, K>, 'to' | 'line' | 'slot' | 'rest'>

interface LaneView<T, K> {
  key: K
  dataLane: string
  /** The swimlane key as text, or undefined with no `@swimlanes`. */
  dataSwimlane: string | undefined
  label: string
  /** The name of the lane listbox: the lane label, with the swimlane label in a swimlane. */
  listLabel: string
  titleId: string
  /** The swimlane key, or undefined with no `@swimlanes`. */
  swimlane: unknown
  items: ReadonlyArray<T>
  /** The template form: the context of the `<:header>` block of the lane, or null. */
  header: BoardLaneHeaderBlock<K> | null
}

/** A swimlane row: its title and count. */
interface SwimlaneView {
  dataSwimlane: string
  label: string
  titleId: string
  count: number
}

interface RowView<T, K> {
  /** The key of the row in the `#each`: the swimlane key as text. */
  key: string
  /** Null with no `@swimlanes`: the lanes then render with no row element. */
  swimlane: SwimlaneView | null
  lanes: Array<LaneView<T, K>>
}

/** A swimlane row (role=group, with a heading), or only the block with no swimlane. */
const SwimlaneRow: TOC<{
  Args: { swimlane: SwimlaneView | null; headingLevel: number }
  Blocks: { default: [] }
}> = <template>
  {{~#if @swimlane~}}
    <div
      class='lt-board-swimlane'
      role='group'
      aria-labelledby={{@swimlane.titleId}}
      data-swimlane={{@swimlane.dataSwimlane}}
    >
      <div
        class='lt-board-swimlane-title'
        id={{@swimlane.titleId}}
        role='heading'
        aria-level={{@headingLevel}}
      >
        {{@swimlane.label}}
        <span class='lt-board-lane-count'>{{@swimlane.count}}</span>
      </div>
      {{yield}}
    </div>
  {{~else~}}
    {{yield}}
  {{~/if~}}
</template>

/** The board for its parts: they do not read the types of the items and the keys. */
type BoardParts = LatticeBoard<unknown, unknown, ReadonlyArray<unknown> | undefined>

/** The title of a lane: the label and the card count, or the `<:header>` block. */
const LaneTitle: TOC<{
  Args: { lane: LaneView<unknown, unknown>; level: number }
  Blocks: { default: [unknown] }
}> = <template>
  {{! Glimmer has no dynamic tag, so the title is a heading by role at any level. }}
  <div class='lt-board-lane-title' id={{@lane.titleId}} role='heading' aria-level={{@level}}>
    {{#if @lane.header}}
      <HeaderMode @target={{@lane.key}} @ctx={{@lane.header}} as |b|>{{yield b}}</HeaderMode>
    {{else}}
      {{@lane.label}}
      <span class='lt-board-lane-count'>{{@lane.items.length}}</span>
    {{/if}}
  </div>
</template>

/**
 * A lane: its title, its cards and the drop place. The block gets an item, or in the template
 * form, the declarations.
 */
const BoardLane: TOC<{
  Args: { board: BoardParts; lane: LaneView<unknown, unknown> }
  Blocks: { default: [unknown] }
}> = <template>
  <div
    class='lt-board-lane'
    role='group'
    aria-labelledby={{@lane.titleId}}
    data-lane={{@lane.dataLane}}
    data-swimlane={{@lane.dataSwimlane}}
    data-drop-target={{if (@board.isDropTarget @lane) ''}}
    style={{@board.laneStyle @lane}}
  >
    <LaneTitle @lane={{@lane}} @level={{@board.laneHeadingLevel}} as |b|>{{yield b}}</LaneTitle>
    <LatticeList
      @items={{@lane.items}}
      @label={{@lane.listLabel}}
      @role='listbox'
      @getItemId={{@board.idOf}}
      @estimateSize={{@board.args.estimateSize}}
      @localeText={{@board.args.localeText}}
      as |item index|
    >
      {{#let (@board.idOf item) as |id|}}
        {{! A touch pan on a card starts a drag: the browser does not scroll. }}
        <div
          class='lt-board-card'
          style={{@board.cardStyle @lane id index}}
          data-drag-source={{if (@board.isDragSource id) ''}}
          data-landed={{if (@board.isLanded id) ''}}
          {{@board.card id @board.heldId index}}
        >
          {{#if @board.declared}}
            <CardMode @item={{item}} as |b|>{{yield b}}</CardMode>
          {{else}}
            {{yield item}}
          {{/if}}
        </div>
      {{/let}}
    </LatticeList>
    {{#let (@board.lineFor @lane.key @lane.dataSwimlane) as |line|}}
      {{#if line}}
        <div class='lt-board-drop-line' style={{line}}></div>
      {{/if}}
    {{/let}}
    {{#each (@board.slotsFor @lane) key='key' as |slot|}}
      <div class='lt-board-drop-slot' style={{slot.style}}></div>
    {{/each}}
  </div>
</template>

/** The card that follows the pointer in a drag. */
const DragPreview: TOC<{
  Args: { board: BoardParts; drag: Drag<unknown, unknown> }
  Blocks: { default: [unknown] }
}> = <template>
  <div
    class='lt-board-drag-preview'
    aria-hidden='true'
    data-lifted={{if @board.lifted ''}}
    data-dropping={{if @board.dropping ''}}
    style={{@board.previewStyle}}
  >
    {{#if @board.declared}}
      <CardMode @item={{@drag.item}} as |b|>{{yield b}}</CardMode>
    {{else}}
      {{yield @drag.item}}
    {{/if}}
  </div>
</template>

/** A press must move this far, in px, before it becomes a drag. */
const DRAG_THRESHOLD = 4
/** The pointer scrolls a lane when it is this near (client px) to the top or the bottom edge. */
const SCROLL_EDGE = 32
/** The most px that a lane scrolls in one frame. */
const SCROLL_STEP = 12
/** The tilt for each px of horizontal move between two pointer events. 10 px gives the limit. */
const TILT_PER_PX = 0.1
/** The tilt goes to 0 this many ms after the last pointer move. */
const TILT_REST = 90
/** The put-down commits after this many ms when no `transitionend` comes. */
const DROP_SAFETY = 400
/** The dropped card has `data-landed` for this many ms. */
const LANDED_TIME = 600

const NO_GRAB: Grab = {
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  size: 0,
  inset: { left: 0, top: 0, right: 0 },
}
const NO_TARGET = { to: null, line: 0, slot: null, rest: null } as const
const IDLE = { phase: 'idle' } as const
const TOUCH = htmlSafe('touch-action: none')

const STEPS: Partial<Record<string, number>> = { ArrowUp: -1, ArrowDown: 1 }
const SIDES: Partial<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 }

/** The px that a lane scrolls in one frame for a pointer at `y`: 0 far from the edges. */
function scrollSpeed(y: number, { top, bottom }: DOMRect): number {
  if (y < top + SCROLL_EDGE) return -SCROLL_STEP * (1 - (y - top) / SCROLL_EDGE)
  if (y > bottom - SCROLL_EDGE) return SCROLL_STEP * (1 - (bottom - y) / SCROLL_EDGE)
  return 0
}

/** The px that a card moves for the gap: up after the old place, and down at the new place. */
function gapShift(gap: Drop<unknown> & { from: Place<unknown> | null }, place: Place<unknown>) {
  const { from, to, size } = gap
  const after = from !== null && sameCell(from, place) && place.index > from.index
  const index = after ? place.index - 1 : place.index
  const below = to !== null && sameCell(to, place) && index >= to.index
  return (below ? size : 0) - (after ? size : 0)
}

const px = (n: number) => `${Math.round(n * 100) / 100}px`
const sameLane = (a: unknown, b: unknown) => Object.is(a, b)
const sameCell = (a: Cell<unknown>, b: Cell<unknown>) =>
  sameLane(a.lane, b.lane) && sameLane(a.swimlane, b.swimlane)
const samePlace = (a: Place<unknown> | null, b: Place<unknown> | null) =>
  a === b || (a !== null && b !== null && sameCell(a, b) && a.index === b.index)

/** True when a CSS transition changes the transform of the element. */
function hasTransformTransition(el: HTMLElement): boolean {
  const style = getComputedStyle(el)
  const seconds = (list: string) => list.split(',').map(time => Number.parseFloat(time) || 0)
  const durations = seconds(style.transitionDuration)
  const delays = seconds(style.transitionDelay)
  return style.transitionProperty.split(',').some((name, i) => {
    const property = name.trim()
    if (property !== 'all' && property !== 'transform') return false
    const time = (durations[i % durations.length] ?? 0) + (delays[i % delays.length] ?? 0)
    return time > 0
  })
}

/** True when the preview has a way to go to its rest, and the user allows motion. */
const hasMotion = (from: Point, to: Point, view: Window | null) =>
  view !== null &&
  (Math.abs(to.x - from.x) >= 0.5 || Math.abs(to.y - from.y) >= 0.5) &&
  !view.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The default item ID: the `id` key of the item, as text. */
function defaultItemId(item: unknown): string {
  const id: unknown = is.object(item) ? (item as Record<string, unknown>)['id'] : undefined
  assert(
    'LatticeBoard: give @getItemId, or items with an `id` key',
    is.string(id) || is.number(id) || is.bigint(id),
  )
  return String(id)
}

/** The keys that are in the list more than one time. */
function duplicateKeys(keys: ReadonlyArray<unknown>): unknown[] {
  return keys.filter((key, i) => keys.findIndex(other => sameLane(other, key)) !== i)
}

/** Takes an item out of the lanes that have it. The other lanes keep their arrays. */
function removeItem<T, K>(lanes: Map<K, ReadonlyArray<T>>, item: T) {
  for (const [key, items] of lanes) {
    if (items.includes(item))
      lanes.set(
        key,
        items.filter(i => i !== item),
      )
  }
}

/** The rendered options of a lane, in index order. */
const optionsIn = (lane: Element, skip: string) =>
  [...lane.querySelectorAll<HTMLElement>('.lt-list-item')]
    .filter(el => el.dataset['itemId'] !== skip)
    .sort((a, b) => Number(a.dataset['index']) - Number(b.dataset['index']))

export default class LatticeBoard<
  T,
  K,
  L extends ReadonlyArray<unknown> | undefined = undefined,
  S = unknown,
> extends Component<LatticeBoardSignature<T, K, L, S>> {
  /** The cards out of their data place: picked up, or with a move in progress. */
  @tracked private overrides: ReadonlyMap<string, { place: Place<K>; token: object }> = new Map()
  @tracked private held: Held<T, K> | null = null
  /** The phase of the pointer drag, with the data of the drag. */
  @tracked private pointer: Pointer<T, K> = IDLE
  /** The drop place of the pointer drag. */
  @tracked private drop: Drop<K> | null = null
  /** The card that was dropped a short time ago. */
  @tracked private landedId: string | null = null
  @tracked message = ''

  private _root: HTMLElement | null = null
  /** A card to focus when it renders, and while it is picked up. */
  private _focusId: string | null = null
  private _suppressClick = false
  private _endDrag: (() => void) | null = null
  private _landTimer: ReturnType<typeof setTimeout> | undefined
  /** Ends the wait for the frame that marks a card again, with no mark. */
  private _endLand: (() => void) | null = null

  /** The template form: the `<b.Lane>` declarations of the block. */
  registry = laneRegistry()

  constructor(owner: Owner, args: LatticeBoardSignature<T, K, L, S>['Args']) {
    super(owner, args)
    registerDestructor(this, () => {
      this._endDrag?.()
      this._endLand?.()
      clearTimeout(this._landTimer)
    })
  }

  /** The pointer drag after the threshold (the phases `dragging` and `dropping`), or null. */
  get drag(): Drag<T, K> | null {
    const pointer = this.pointer
    return pointer.phase === 'dragging' || pointer.phase === 'dropping' ? pointer : null
  }

  /** `dragging` or `dropping` for `data-drag-phase`, or undefined with no drag. */
  get dragPhase(): 'dragging' | 'dropping' | undefined {
    const phase = this.pointer.phase
    return phase === 'dragging' || phase === 'dropping' ? phase : undefined
  }

  get lifted(): boolean {
    return this.pointer.phase === 'dragging'
  }

  get dropping(): boolean {
    return this.pointer.phase === 'dropping'
  }

  /** True with `@dropPlace='gap'`. */
  get gapped(): boolean {
    return this.args.dropPlace === 'gap'
  }

  private get boardId() {
    return guidFor(this)
  }

  /** True in the template form: the block declares the lanes and the card. */
  get declared(): boolean {
    return this.args.lanes === undefined
  }

  get parts(): BoardParts {
    return this as unknown as BoardParts
  }

  /** The block value of its form: the type of the block depends on `@lanes` (`L`). */
  asBlock = (value: unknown) => value as LatticeBoardBlock<T, K, L>

  // The template form reads the registry. Nothing reads it before the declarations block, which
  // renders before `div.lt-board`: a registration writes tracked state (ADR 0028).

  /** The lane keys, in order: `@lanes`, or the `<b.Lane>` declarations in template order. */
  @cached get laneKeys(): ReadonlyArray<K> {
    const lanes = this.args.lanes
    if (lanes !== undefined) return lanes
    const keys = this.registry.items.map(lane => lane.key as K)
    const twice = duplicateKeys(keys)
    assert(
      `LatticeBoard "${this.args.label}": two lanes have the key "${twice.map(String).join('", "')}"`,
      twice.length === 0,
    )
    return keys
  }

  /** The template form: the declared lanes by key. */
  @cached private get declaredLanes(): Map<unknown, DeclaredLane> {
    return new Map(this.registry.items.map(lane => [lane.key, lane]))
  }

  /** The label of a lane: `@laneLabel`, or the `@label` of its declaration. */
  private labelOf(lane: K): string {
    if (!this.declared) return this.args.laneLabel?.(lane) ?? String(lane)
    return this.declaredLanes.get(lane)?.label ?? String(lane)
  }

  @cached private get itemById(): Map<string, T> {
    return new Map(this.args.items.map(item => [this.idOf(item), item]))
  }

  /** True when the board has `@swimlanes`. */
  get swimlaned(): boolean {
    return this.args.swimlanes !== undefined
  }

  /** The swimlane keys, in order. With no `@swimlanes`, one swimlane with the key undefined. */
  @cached get swimlaneKeys(): ReadonlyArray<unknown> {
    const keys = this.args.swimlanes
    if (keys === undefined) return [undefined]
    assert(
      `LatticeBoard "${this.args.label}": give @swimlaneOf with @swimlanes`,
      this.args.swimlaneOf !== undefined,
    )
    const twice = duplicateKeys(keys)
    assert(
      `LatticeBoard "${this.args.label}": two swimlanes have the key "${twice.map(String).join('", "')}"`,
      twice.length === 0,
    )
    return keys
  }

  private swimlaneOf(item: T): unknown {
    return this.swimlaned ? this.args.swimlaneOf?.(item) : undefined
  }

  private swimlaneLabelOf(swimlane: unknown): string {
    return this.args.swimlaneLabel?.(swimlane as S) ?? String(swimlane)
  }

  /** The name of a cell: the lane label, and the swimlane label on a board with swimlanes. */
  private cellLabel(cell: Cell<K>): string {
    const lane = this.labelOf(cell.lane)
    if (!this.swimlaned) return lane
    return this.l.t('board.cell', { lane, swimlane: this.swimlaneLabelOf(cell.swimlane) })
  }

  /** The items of each cell (swimlane, then lane), from the data only. */
  @cached private get baseCells(): Map<unknown, Map<K, T[]>> {
    const rows = new Map(
      this.swimlaneKeys.map(swimlane => [
        swimlane,
        new Map<K, T[]>(this.laneKeys.map(key => [key, []])),
      ]),
    )
    for (const item of this.args.items)
      rows.get(this.swimlaneOf(item))?.get(this.args.laneOf(item))?.push(item)
    return rows
  }

  /** The items of each cell, with the overrides. A cell with no override keeps its array. */
  @cached get cellItems(): Map<unknown, Map<K, ReadonlyArray<T>>> {
    const rows = new Map(
      [...this.baseCells].map(([swimlane, lanes]) => [
        swimlane,
        new Map<K, ReadonlyArray<T>>(lanes),
      ]),
    )
    for (const [id, { place }] of this.overrides) {
      const item = this.itemById.get(id)
      const row = rows.get(place.swimlane)
      if (item === undefined || row === undefined || !row.has(place.lane)) continue
      for (const lanes of rows.values()) removeItem(lanes, item)
      const target = [...(row.get(place.lane) ?? [])]
      target.splice(Math.min(place.index, target.length), 0, item)
      row.set(place.lane, target)
    }
    return rows
  }

  private itemsIn(cell: Cell<K>): ReadonlyArray<T> {
    return this.cellItems.get(cell.swimlane)?.get(cell.lane) ?? []
  }

  @cached get rows(): Array<RowView<T, K>> {
    const laneCount = this.laneKeys.length
    return this.swimlaneKeys.map((swimlane, s) => {
      const lanes = this.laneKeys.map((key, i) => {
        const cell = { lane: key, swimlane }
        const label = this.labelOf(key)
        const items = this.itemsIn(cell)
        const header = this.declared && this.declaredLanes.get(key)?.hasHeader === true
        return {
          key,
          dataLane: String(key),
          dataSwimlane: this.swimlaned ? String(swimlane) : undefined,
          label,
          swimlane,
          listLabel: this.cellLabel(cell),
          titleId: `${this.boardId}-lane-${s * laneCount + i}`,
          items,
          header: header ? { key, label, count: items.length } : null,
        }
      })
      const view: SwimlaneView | null = this.swimlaned
        ? {
            dataSwimlane: String(swimlane),
            label: this.swimlaneLabelOf(swimlane),
            titleId: `${this.boardId}-swimlane-${s}`,
            count: lanes.reduce((sum, lane) => sum + lane.items.length, 0),
          }
        : null
      return { key: String(swimlane), swimlane: view, lanes }
    })
  }

  idOf = (item: T): string => this.args.getItemId?.(item) ?? defaultItemId(item)

  get headingLevel() {
    return this.args.headingLevel ?? 3
  }

  /** The heading level of the lane titles: one more, under a swimlane title. */
  get laneHeadingLevel() {
    return this.headingLevel + (this.swimlaned ? 1 : 0)
  }

  get heldId() {
    return this.held?.id
  }

  /** The style of the drop line in a lane, or undefined. It reads only the drag. */
  lineFor = (lane: K, swimlane: string | undefined): SafeString | undefined => {
    const drag = this.drag
    if (this.gapped) return undefined
    if (drag === null || drag.to === null || !sameLane(drag.to.lane, lane)) return undefined
    if (this.swimlaned && String(drag.to.swimlane) !== swimlane) return undefined
    return htmlSafe(`inset-block-start: ${px(drag.line)}`)
  }

  get previewStyle(): SafeString {
    const drag = this.drag
    if (drag === null) return htmlSafe('')
    return htmlSafe(
      `position: absolute; left: 0; top: 0; pointer-events: none; inline-size: ${px(drag.width)}; ` +
        `transform: translate(${px(drag.x)}, ${px(drag.y)}); ` +
        `--lt-board-drag-tilt: ${Math.round(drag.tilt * 1000) / 1000}`,
    )
  }

  // The hooks of the drop place (ADR 0036) ----------------------------------------------------

  /** The drop place with the place of the dragged card in the data now, or null. */
  @cached private get gap(): (Drop<K> & { from: Place<K> | null }) | null {
    const drop = this.drop
    return drop === null ? null : { ...drop, from: this.placeOf(drop.id) }
  }

  /** True for the lane that holds the drop place (`data-drop-target`). */
  isDropTarget = (lane: LaneView<T, K>): boolean => {
    const to = this.drop?.to ?? null
    return to !== null && sameCell(to, { lane: lane.key, swimlane: lane.swimlane })
  }

  /**
   * With the gap: the slot of a lane, or no slot. The key is the index of the drop place, so
   * each place gets a new slot element, and an app can animate the slot when it shows.
   */
  slotsFor = (lane: LaneView<T, K>): Array<{ key: string; style: SafeString }> => {
    const drag = this.drag
    if (!this.gapped || drag === null || drag.slot === null || drag.to === null) return []
    if (!sameCell(drag.to, { lane: lane.key, swimlane: lane.swimlane })) return []
    const { left, top, width, height } = drag.slot
    const style = htmlSafe(
      `left: ${px(left)}; top: ${px(top)}; inline-size: ${px(width)}; block-size: ${px(height)}`,
    )
    return [{ key: String(drag.to.index), style }]
  }

  /**
   * With the gap: the room that a lane gets or loses at its end (`--lt-board-gap`). The lane of
   * the drop place gets the height of the card, and the source lane loses it.
   */
  laneStyle = (lane: LaneView<T, K>): SafeString | undefined => {
    const gap = this.gapped ? this.gap : null
    if (gap === null) return undefined
    const cell = { lane: lane.key, swimlane: lane.swimlane }
    const source = gap.from !== null && sameCell(gap.from, cell)
    const target = gap.to !== null && sameCell(gap.to, cell)
    if (source === target) return undefined
    return htmlSafe(`--lt-board-gap: ${px(target ? gap.size : -gap.size)}`)
  }

  /** True for the card that a pointer drag moves, with the gap (`data-drag-source`). */
  isDragSource = (id: string): boolean => this.gapped && this.drop?.id === id

  isLanded = (id: string): boolean => this.landedId === id

  /**
   * The style of a card. With the gap, a card moves with a transform: up by the height of the
   * dragged card when it is after the old place, and down when it is at or after the gap.
   */
  cardStyle = (lane: LaneView<T, K>, id: string, index: number): SafeString => {
    const gap = this.gapped ? this.gap : null
    if (gap === null || gap.id === id) return TOUCH
    const shift = gapShift(gap, { lane: lane.key, swimlane: lane.swimlane, index })
    return shift === 0 ? TOUCH : htmlSafe(`touch-action: none; transform: translateY(${px(shift)})`)
  }

  private setDrop(id: string, to: Place<K> | null, size: number) {
    const drop = this.drop
    if (drop !== null && drop.id === id && drop.size === size && samePlace(drop.to, to)) return
    this.drop = { id, to, size }
  }

  /**
   * Mark the dropped card (`data-landed`) for a short time. When the card has the mark from a
   * drop before, the mark goes away and comes back in the next frame, so a CSS animation of the
   * app plays again.
   */
  private land(id: string) {
    clearTimeout(this._landTimer)
    this._endLand?.()
    const mark = () => {
      this.landedId = id
      this._landTimer = setTimeout(() => {
        if (!this.isDestroying) this.landedId = null
      }, LANDED_TIME)
    }
    if (this.landedId !== id) return mark()
    this.landedId = null
    // A test waiter: a test waits for the mark.
    void waitForPromise(
      new Promise<void>(resolve => {
        const frame = requestAnimationFrame(() => {
          this._endLand = null
          resolve()
          if (!this.isDestroying) mark()
        })
        this._endLand = () => {
          this._endLand = null
          cancelAnimationFrame(frame)
          resolve()
        }
      }),
    )
  }

  // Places and announcements ------------------------------------------------------------------

  /** The locale text of this component (ADR 0024): `@localeText`, then the owner text. */
  @cached get l(): LatticeLocale {
    return latticeLocale(getOwner(this), this.args.localeText)
  }

  private placeOf(id: string): Place<K> | null {
    const item = this.itemById.get(id)
    if (item === undefined) return null
    for (const [swimlane, lanes] of this.cellItems) {
      for (const [lane, items] of lanes) {
        const index = items.indexOf(item)
        if (index >= 0) return { lane, swimlane, index }
      }
    }
    return null
  }

  private countIn(cell: Cell<K>) {
    return this.itemsIn(cell).length
  }

  /** The params of a place in a message: the cell label, the position and the card count. */
  private where(place: Place<K>) {
    const lane = this.cellLabel(place)
    return { lane, position: place.index + 1, total: this.countIn(place) }
  }

  private setOverride(id: string, place: Place<K> | null): object {
    const next = new Map(this.overrides)
    const token = {}
    if (place === null) next.delete(id)
    else next.set(id, { place, token })
    this.overrides = next
    return token
  }

  /** Drop a card: call @onMove, and show the new place while its promise is in progress. */
  private commit(card: Held<T, K>, to: Place<K>) {
    // The item of the data now: `@items` can change while the user holds the card.
    const item = this.itemById.get(card.id)
    if (item === undefined) return this.cancel(card)
    const token = this.setOverride(card.id, to)
    this.message = this.l.t('board.dropped', { card: card.name, ...this.where(to) })
    this.land(card.id)
    if (samePlace(to, card.from)) {
      this.setOverride(card.id, null)
      return
    }
    const settle = (failed: boolean) => {
      if (this.isDestroying || this.overrides.get(card.id)?.token !== token) return
      this.setOverride(card.id, null)
      if (failed) {
        this.message = this.l.t('board.moveFailed', {
          card: card.name,
          lane: this.cellLabel(card.from),
        })
      }
    }
    let result: unknown
    try {
      result = this.args.onMove?.(
        item,
        to.lane,
        to.index,
        card.from.lane,
        to.swimlane as S | undefined,
        card.from.swimlane as S | undefined,
      )
    } catch (error) {
      // A throw is a failure, as a reject is. The app still gets its error.
      settle(true)
      throw error
    }
    // Not a test waiter: a test must see the card in its new place while the promise waits.
    if (is.promise(result))
      result.then(
        () => settle(false),
        () => settle(true),
      )
    else settle(false)
  }

  // Modifiers ---------------------------------------------------------------------------------

  setup = modifier((root: HTMLElement) => {
    this._root = root
    const doc = root.ownerDocument
    doc.addEventListener('pointerdown', this.onDocumentPointerDown, { capture: true })
    return () => {
      doc.removeEventListener('pointerdown', this.onDocumentPointerDown, { capture: true })
      this._root = null
    }
  })

  /** On each card: mark the picked-up card, and give it the focus when it renders or moves. */
  // The held ID and the index are arguments so that the modifier runs again when they change.
  card = modifier((el: HTMLElement, [id, heldId]: [string, string | undefined, number]) => {
    const option = el.closest<HTMLElement>('.lt-list-item')
    if (option === null) return
    option.toggleAttribute('data-picked-up', id === heldId)
    // When the picked-up card leaves the DOM, it can come back in another lane, or not at all.
    const teardown = id === heldId ? () => this.checkHeld() : undefined
    if (id !== this._focusId) return teardown
    if (heldId !== id) this._focusId = null
    // After the render: a focus fires `focusin`, and the lane list writes tracked state there.
    queueMicrotask(() => {
      if (!option.isConnected) return
      option.focus({ preventScroll: true })
      option.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    })
    return teardown
  })

  // Keyboard ----------------------------------------------------------------------------------

  /** The option of a board card that is the event target, or null. */
  private cardOf(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof HTMLElement) || !target.classList.contains('lt-list-item')) return null
    const lane = target.closest('.lt-board-lane')
    return lane !== null && lane.closest('.lt-board') === this._root ? target : null
  }

  /** The lane elements of this board (not of a board in a card), in cell order. */
  private laneElements(): HTMLElement[] {
    const root = this._root
    if (root === null) return []
    return [...root.querySelectorAll<HTMLElement>('.lt-board-lane')].filter(
      el => el.closest('.lt-board') === root,
    )
  }

  /** The DOM order is the cell order: the swimlanes, then the lanes in each one. */
  private laneElement(cell: Cell<K>): HTMLElement | null {
    const lane = this.laneKeys.indexOf(cell.lane)
    const swimlane = this.swimlaneKeys.indexOf(cell.swimlane)
    if (lane < 0 || swimlane < 0) return null
    return this.laneElements()[swimlane * this.laneKeys.length + lane] ?? null
  }

  // In the capture phase: the lane listbox must not see Space (select) or the arrows of a move.
  onKeyDown = (event: KeyboardEvent) => {
    const option = this.cardOf(event.target)
    const id = option?.dataset['itemId']
    if (option === null || id === undefined || this.drag !== null) return
    const held = this.held
    if (held === null) {
      if (event.key !== ' ') return
      this.stop(event)
      this.pickUp(id, option)
      return
    }
    if (held.id === id) this.heldKey(event, held, option)
  }

  /** A key while a card is picked up: drop it, put it back, or move it. */
  private heldKey(event: KeyboardEvent, held: Held<T, K>, option: HTMLElement) {
    const move = this.moveOf(event.key, held, option)
    if (move === undefined) return
    this.stop(event)
    move()
  }

  private moveOf(key: string, held: Held<T, K>, option: HTMLElement): (() => void) | undefined {
    const step = STEPS[key]
    if (step !== undefined) return () => this.moveInLane(held, step)
    const side = SIDES[key]
    if (side !== undefined) {
      return () => this.moveToLane(held, option, isRTL(option) ? -side : side)
    }
    if (key === 'Escape') return () => this.cancel(held)
    if (key !== ' ' && key !== 'Enter') return undefined
    return () => {
      this.held = null
      this.commit(held, this.placeOf(held.id) ?? held.from)
    }
  }

  /** Put a picked-up card back in its old place. */
  private cancel(held: Held<T, K>) {
    this.held = null
    this.setOverride(held.id, null)
    this.message = this.itemById.has(held.id)
      ? this.l.t('board.moveCanceled', { card: held.name, ...this.where(held.from) })
      : this.l.t('board.moveCanceledRemoved', { card: held.name })
  }

  /** Cancel a keyboard move when the user goes out of the board: the card keeps no focus. */
  private leave(target: EventTarget | null) {
    const held = this.held
    const root = this._root
    if (held === null || root === null || !(target instanceof Node) || root.contains(target)) return
    this._focusId = null
    this.cancel(held)
  }

  // The focus goes to an element out of the board (Tab). A focusout with no `relatedTarget`
  // also comes when the lane moves the card in the DOM, so it does not cancel.
  onFocusOut = (event: FocusEvent) => this.leave(event.relatedTarget)

  // A press out of the board, also on content that cannot have the focus.
  onDocumentPointerDown = (event: PointerEvent) => this.leave(event.target)

  /** After the render: cancel the keyboard move if the picked-up card is not rendered. */
  private checkHeld() {
    const check = new Promise<void>(resolve =>
      setTimeout(() => {
        resolve()
        const held = this.held
        const root = this._root
        if (held === null || this.isDestroying || root === null) return
        if (root.querySelector(`.lt-list-item[data-item-id="${CSS.escape(held.id)}"]`)) return
        this._focusId = null
        this.cancel(held)
      }),
    )
    void waitForPromise(check)
  }

  private stop(event: Event) {
    event.preventDefault()
    event.stopPropagation()
  }

  private pickUp(id: string, option: HTMLElement) {
    const item = this.itemById.get(id)
    const from = this.placeOf(id)
    if (item === undefined || from === null) return
    const name = this.nameOf(item, option)
    this.held = { id, item, name, from }
    this._focusId = id
    this.message = this.l.t('board.pickedUp', { card: name })
  }

  /** Move up or down in the cell. Past the end of the cell, go to the next or previous swimlane. */
  private moveInLane(held: Held<T, K>, step: number) {
    const place = this.placeOf(held.id)
    if (place === null) return
    const index = place.index + step
    if (index >= 0 && index < this.countIn(place)) {
      this.moveTo(held, { ...place, index })
      return
    }
    const next = this.swimlaneKeys.indexOf(place.swimlane) + step
    if (!this.swimlaned || next < 0 || next >= this.swimlaneKeys.length) return
    const cell = { lane: place.lane, swimlane: this.swimlaneKeys[next] }
    this.moveTo(held, { ...cell, index: step < 0 ? this.countIn(cell) : 0 })
  }

  /** Move to the next or the previous lane, at the height of the card in the view. */
  private moveToLane(held: Held<T, K>, option: HTMLElement, side: number) {
    const place = this.placeOf(held.id)
    if (place === null) return
    const lane = this.laneKeys[this.laneKeys.indexOf(place.lane) + side]
    if (lane === undefined) return
    const cell = { lane, swimlane: place.swimlane }
    const laneEl = this.laneElement(cell)
    if (laneEl === null) return
    const index = indexAt(optionsIn(laneEl, held.id), option.getBoundingClientRect().top)
    this.moveTo(held, { ...cell, index })
  }

  private moveTo(held: Held<T, K>, place: Place<K>) {
    this.setOverride(held.id, place)
    this.message = this.l.t('board.moved', { card: held.name, ...this.where(place) })
  }

  // Pointer -----------------------------------------------------------------------------------

  /** The card of a press that can start a drag, or null. */
  private pressedCard({ button, target }: PointerEvent): HTMLElement | null {
    if (button !== 0 || this.held !== null || this._endDrag !== null) return null
    return target instanceof Element ? this.cardOf(target.closest('.lt-list-item')) : null
  }

  onPointerDown = (event: PointerEvent) => {
    this._suppressClick = false
    const option = this.pressedCard(event)
    const id = option?.dataset['itemId']
    const root = this._root
    if (option === null || id === undefined || root === null) return
    const doc = root.ownerDocument
    const startX = event.clientX
    const startY = event.clientY
    let card: Held<T, K> | null = null
    let grab = NO_GRAB
    let last = { x: startX, y: startY }
    let frame = 0
    let tiltTimer: ReturnType<typeof setTimeout> | undefined
    /** Ends the wait of the put-down, with no commit. */
    let endWait: (() => void) | null = null

    const scrollLoop = () => {
      frame = 0
      const drag = this.pointer
      if (drag.phase !== 'dragging') return
      const lane = drag.to === null ? null : this.laneElement(drag.to)
      const scroller = lane?.querySelector<HTMLElement>('.lt-list-scroller')
      const box = scroller?.getBoundingClientRect()
      if (!scroller || box === undefined) return
      const speed = scrollSpeed(last.y, box)
      if (speed === 0) return
      scroller.scrollTop += speed
      this.track({ card, grab }, last, drag.tilt)
      frame = requestAnimationFrame(scrollLoop)
    }

    // With the gap: the slot is at a place in the lane, so a scroll of the lane moves it.
    const onScroll = () => {
      const drag = this.pointer
      if (drag.phase === 'dragging') this.track({ card, grab }, last, drag.tilt)
    }

    /** Starts the drag after the threshold. False: there is no drag. */
    const begin = (e: PointerEvent): boolean => {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) < DRAG_THRESHOLD) return false
      card = this.startDrag(id, option)
      if (card === null) {
        end(e)
        return false
      }
      grab = this.grabOf(option, startX, startY)
      if (this.gapped) {
        // The gap starts at the place of the card, so no card moves at the pickup.
        this.setDrop(card.id, card.from, grab.size)
        root.addEventListener('scroll', onScroll, { capture: true, passive: true })
      }
      capturePointer(option, event.pointerId)
      return true
    }

    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId || this.pointer.phase === 'dropping') return
      const dx = e.clientX - last.x
      last = { x: e.clientX, y: e.clientY }
      if (card === null && !begin(e)) return
      const tilt = Math.max(-1, Math.min(1, (dx / this.ratio()) * TILT_PER_PX))
      this.track({ card, grab }, last, tilt)
      clearTimeout(tiltTimer)
      tiltTimer = setTimeout(() => {
        const drag = this.pointer
        if (drag.phase === 'dragging' && drag.tilt !== 0) this.pointer = { ...drag, tilt: 0 }
      }, TILT_REST)
      if (frame === 0) frame = requestAnimationFrame(scrollLoop)
    }

    const end = (e: PointerEvent | null) => {
      if (e !== null && e.pointerId !== event.pointerId) return
      const pointer = this.pointer
      if (pointer.phase === 'dropping') {
        // The put-down is in progress: only pointercancel ends it.
        if (e?.type === 'pointercancel') cleanup()
        return
      }
      if (card === null || pointer.phase !== 'dragging') return cleanup()
      // The click after a drag must not select the card. The next press clears this.
      this._suppressClick = true
      if (e?.type === 'pointerup' && pointer.to !== null) putDown(card, pointer, pointer.to)
      else cleanup()
    }

    /**
     * Put the card down: the preview moves to the drop place, and the commit comes after the
     * transition of the preview. The board waits only when the preview has no transform
     * transition before `data-dropping` and has one with it. If not, the commit comes at once.
     */
    const putDown = (held: Held<T, K>, drag: Drag<T, K>, to: Place<K>) => {
      const finish = () => {
        cleanup()
        this.commit(held, to)
      }
      stopTrack()
      const preview = root.querySelector<HTMLElement>(':scope > .lt-board-drag-preview')
      const rest = drag.rest
      if (preview === null || rest === null || !hasMotion(drag, rest, doc.defaultView)) {
        return finish()
      }
      // The board waits only when `data-dropping` adds the transform transition. A transition
      // that the preview has in all its states is not a put-down: the commit comes at once.
      const before = hasTransformTransition(preview)
      // The attributes now, not after the render: the transition of the app is on them.
      preview.removeAttribute('data-lifted')
      preview.setAttribute('data-dropping', '')
      if (before || !hasTransformTransition(preview)) return finish()
      this.pointer = { ...drag, phase: 'dropping', x: rest.x, y: rest.y, tilt: 0 }
      // A test waiter: a test waits for the commit.
      void waitForPromise(
        new Promise<void>(resolve => {
          const onEnd = (e: TransitionEvent) => {
            if (e.target !== preview || e.propertyName !== 'transform') return
            finish()
          }
          const timer = setTimeout(finish, DROP_SAFETY)
          preview.addEventListener('transitionend', onEnd)
          endWait = () => {
            endWait = null
            clearTimeout(timer)
            preview.removeEventListener('transitionend', onEnd)
            resolve()
          }
        }),
      )
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || card === null) return
      this.stop(e)
      this.message = this.l.t('board.moveCanceled', { card: card.name, ...this.where(card.from) })
      card = null
      cleanup()
    }

    const onUp = (e: PointerEvent) => end(e)

    /** The preview follows the pointer no more. */
    const stopTrack = () => {
      doc.removeEventListener('pointermove', move)
      root.removeEventListener('scroll', onScroll, { capture: true })
      if (frame !== 0) cancelAnimationFrame(frame)
      frame = 0
      clearTimeout(tiltTimer)
      releasePointer(option, event.pointerId)
    }

    const cleanup = () => {
      stopTrack()
      endWait?.()
      doc.removeEventListener('pointerup', onUp)
      doc.removeEventListener('pointercancel', onUp)
      doc.removeEventListener('keydown', onKey, { capture: true })
      this._endDrag = null
      if (this.isDestroying) return
      if (this.pointer.phase !== 'idle') this.pointer = IDLE
      if (this.drop !== null) this.drop = null
    }

    doc.addEventListener('pointermove', move)
    doc.addEventListener('pointerup', onUp)
    doc.addEventListener('pointercancel', onUp)
    doc.addEventListener('keydown', onKey, { capture: true })
    this._endDrag = cleanup
    this.pointer = { phase: 'pressed' }
  }

  private startDrag(id: string, option: HTMLElement): Held<T, K> | null {
    const item = this.itemById.get(id)
    const from = this.placeOf(id)
    if (item === undefined || from === null) return null
    return { id, item, name: this.nameOf(item, option), from }
  }

  private nameOf(item: T, option: HTMLElement) {
    return this.args.cardLabel?.(item) ?? option.textContent?.trim() ?? ''
  }

  /** Client px to board px: a transform on the page (the test container scale) changes it. */
  private ratio() {
    const root = this._root
    if (root === null || root.offsetWidth === 0) return 1
    return root.getBoundingClientRect().width / root.offsetWidth || 1
  }

  /**
   * Where a press at (x, y), in client px, holds a card. The preview has the box of the option.
   * With the gap, it has the box of `.lt-board-card`, so the card lifts from its place.
   */
  private grabOf(option: HTMLElement, x: number, y: number): Grab {
    const ratio = this.ratio()
    const outer = option.getBoundingClientRect()
    const card = this.gapped ? option.querySelector('.lt-board-card') : null
    const inner = card?.getBoundingClientRect() ?? outer
    return {
      x: (x - inner.left) / ratio,
      y: (y - inner.top) / ratio,
      width: inner.width / ratio,
      height: inner.height / ratio,
      size: outer.height / ratio,
      inset: {
        left: (inner.left - outer.left) / ratio,
        top: (inner.top - outer.top) / ratio,
        right: (outer.right - inner.right) / ratio,
      },
    }
  }

  /**
   * Update the preview and the drop place for a pointer at (x, y), in client px. The drop place
   * is below the pointer. With the gap, it is below the center of the preview.
   */
  private track({ card, grab }: Hold<T, K>, { x, y }: Point, tilt: number) {
    const root = this._root
    if (card === null || root === null) return
    const ratio = this.ratio()
    const board = root.getBoundingClientRect()
    // With the gap, the preview and the slot are exact: their places are from the padding box
    // of the element that holds them, so the border of that element is not a part of them.
    const origin = this.gapped
      ? { x: board.left + root.clientLeft * ratio, y: board.top + root.clientTop * ratio }
      : { x: board.left, y: board.top }
    const probe = this.gapped
      ? {
          x: x + (grab.width / 2 - grab.x) * ratio,
          y: y + (grab.height / 2 - grab.y) * ratio,
        }
      : { x, y }
    const target = this.targetAt({ card, grab }, probe, origin)
    this.pointer = {
      phase: 'dragging',
      ...card,
      ...target,
      x: (x - origin.x) / ratio - grab.x,
      y: (y - origin.y) / ratio - grab.y,
      width: grab.width,
      tilt,
    }
    this.setDrop(card.id, target.to, grab.size)
  }

  /** The drop place at a point, in client px, or no place out of the lanes. */
  private targetAt(hold: { card: Held<T, K>; grab: Grab }, probe: Point, origin: Point): Target<K> {
    const lanes = this.laneElements()
    const cells = this.swimlaneKeys.flatMap(swimlane =>
      this.laneKeys.map(lane => ({ lane, swimlane })),
    )
    let i = -1
    // When lanes overlap, the last one is on top.
    lanes.forEach((lane, at) => {
      if (isOver(lane, probe.x, probe.y, this.swimlaned)) i = at
    })
    const cell = cells[i]
    const lane = lanes[i]
    if (cell === undefined || lane === undefined) return NO_TARGET
    return this.targetIn(cell, lane, hold, { probe, origin })
  }

  /** The drop place in a lane: the line or the slot, and the place of the preview at rest. */
  private targetIn(
    cell: Cell<K>,
    lane: HTMLElement,
    { card, grab }: { card: Held<T, K>; grab: Grab },
    { probe, origin }: { probe: Point; origin: Point },
  ): Target<K> {
    const ratio = this.ratio()
    const { box, view, sizer } = laneBoxes(lane)
    const options = optionsIn(lane, card.id)
    const place = this.gapped
      ? gapAt(options, probe.y, view.top, this.openGap(cell, card, grab.size * ratio))
      : lineAt(options, probe.y, view.top, sameCell(cell, card.from) ? card.from.index : undefined)
    // The line, the slot and the put-down point stay in the view of the lane scroller. A virtual
    // lane renders cards that are out of the view.
    const at = Math.max(view.top, Math.min(place.at, view.bottom))
    const { inset } = grab
    const target: Target<K> = {
      to: { ...cell, index: place.index },
      line: 0,
      slot: null,
      rest: {
        x: (sizer.left - origin.x) / ratio + inset.left,
        y: (at - origin.y) / ratio + inset.top,
      },
    }
    if (!this.gapped) return { ...target, line: (at - box.top) / ratio }
    const slot = {
      left: (sizer.left - box.left) / ratio - lane.clientLeft + inset.left,
      top: (at - box.top) / ratio - lane.clientTop + inset.top,
      width: sizer.width / ratio - inset.left - inset.right,
      height: grab.height,
    }
    return { ...target, slot }
  }

  /** The gap that shows now in a cell, and the place of the dragged card in the data now. */
  private openGap(cell: Cell<K>, card: Held<T, K>, size: number): OpenGap {
    const from = this.placeOf(card.id) ?? card.from
    const shown = this.drop?.to ?? null
    return {
      source: sameCell(cell, from) ? from.index : undefined,
      open: shown !== null && sameCell(shown, cell) ? shown.index : undefined,
      size,
    }
  }

  // In the capture phase: the click after a drag must not reach the lane listbox.
  onClick = (event: MouseEvent) => {
    if (!this._suppressClick) return
    this._suppressClick = false
    this.stop(event)
  }

  <template>
    {{~! The template form (ADR 0028): the declarations render first, and render no element. ~}}
    {{~#if this.declared~}}
      <DeclareMode @registry={{this.registry}} as |b|>{{yield (this.asBlock b)}}</DeclareMode>
    {{~/if~}}
    {{! eslint-disable-next-line ember/template-no-invalid-interactive -- The keys and the press are of the cards in the region. }}
    <div
      class='lt-board'
      role='region'
      aria-label={{@label}}
      data-swimlanes={{if this.swimlaned ''}}
      data-drop-place={{if this.gapped 'gap'}}
      data-drag-phase={{this.dragPhase}}
      {{this.setup}}
      {{on 'keydown' this.onKeyDown capture=true}}
      {{on 'click' this.onClick capture=true}}
      {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A drag starts when the pointer goes down. }}
      {{on 'pointerdown' this.onPointerDown}}
      {{on 'focusout' this.onFocusOut}}
      ...attributes
    >
      {{#each this.rows key='key' as |row|}}
        <SwimlaneRow @swimlane={{row.swimlane}} @headingLevel={{this.headingLevel}}>
          {{#each row.lanes key='dataLane' as |lane|}}
            <BoardLane @board={{this.parts}} @lane={{lane}} as |value|>{{yield
                (this.asBlock value)
              }}</BoardLane>
          {{/each}}
        </SwimlaneRow>
      {{/each}}
      <div class='lt-board-live' aria-live='assertive' {{visuallyHidden}}>{{this.message}}</div>
      {{#if this.drag}}
        <DragPreview @board={{this.parts}} @drag={{this.drag}} as |value|>{{yield
            (this.asBlock value)
          }}</DragPreview>
      {{/if}}
    </div>
  </template>
}
