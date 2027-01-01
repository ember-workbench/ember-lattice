// LatticeTimeline: bars on a number axis (ADR 0031). Each item is one row with a bar from its
// start to its end. The rows of one group are together, under a group row. A link goes from the
// end of each blocker to the start of the bar that waits on it, a range line goes under a bar,
// and a band at the foot marks a span. The rows are on the row virtualizer and the axis ticks on
// the horizontal virtualizer: both read the one scroll element. The grid has one tab stop, a bar.
import Component from '@glimmer/component'
import { cached, tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { getOwner } from '@ember/owner'
import { guidFor } from '@ember/object/internals'
import { htmlSafe } from '@ember/template'
import type { SafeString } from '@ember/template'
import { waitForPromise } from '@ember/test-waiters'
import { modifier } from 'ember-modifier'
import is from '@sindresorhus/is'
import { latticeLocale } from '@ember-lattice/core'
import type { LatticeLocale, LatticeLocaleTextOverride } from '@ember-lattice/core'
import type { TOC } from '@ember/component/template-only'
import { VirtualScroll, VirtualizerState, defaultRangeExtractor } from '@ember-lattice/virtual'
import type { Range, VirtualizerStateOptions } from '@ember-lattice/virtual'
import { isOutside } from '../virtual-range.ts'
import { isRTL } from '@ember-joinery/primitives/direction'
import { visuallyHidden } from '@ember-joinery/primitives/visually-hidden'

/** A span on the axis, from one value to another. */
export interface TimelineRange {
  from: number
  to: number
}

/** One item of the timeline: one row, with one bar. */
export interface TimelineItem {
  /** The ID. Each item has its own. */
  id: string
  /** The start of the bar on the axis. */
  start: number
  /** The end of the bar on the axis. */
  end: number
  /** The group of the item. The rows of one group are together, under a group row. */
  group?: string
  /** The text on the bar. Default: the ID. */
  label?: string
  /**
   * The accessible text after the label of the bar: the name of the bar is the label, then this
   * text (the `timeline.bar` locale text), so the name always has the visible label (WCAG 2.5.3).
   * Default: the start and the end (the `timeline.span` locale text).
   */
  description?: string
  /** A range line under the bar, from `from` to `to` on the axis. */
  range?: TimelineRange | null
  /** The IDs of the items that this item waits on. A link goes from the end of each one. */
  after?: ReadonlyArray<string>
  /** The tone of the bar, for the style: `data-tone` on the bar (for example `done`). */
  tone?: string
  /** True for a bar on the critical path: `data-critical` on the bar. */
  critical?: boolean
}

/** `line` (default): a line across the band. `diamond`: a diamond. `none`: the label only. */
export type TimelineMarkShape = 'line' | 'diamond' | 'none'

/** A mark on the band, with its label under it. */
export interface TimelineMark {
  at: number
  label: string
  shape?: TimelineMarkShape
}

/** The band in the foot row: a span of the axis with marks, for example where a plan ends. */
export interface TimelineBand {
  /** The title of the foot row. */
  label: string
  /** A second line under the title. */
  note?: string
  from: number
  to: number
  marks?: ReadonlyArray<TimelineMark>
}

export interface LatticeTimelineSignature<T extends TimelineItem> {
  Element: HTMLDivElement
  Args: {
    /** The items, in their order in a group. A group comes where its first item is. */
    items: ReadonlyArray<T>
    /** The accessible name of the grid. */
    label: string
    /** The px for one unit of the axis. Default: 24. */
    scale?: number
    /** The step of the ticks on the axis. Default: 1, 2 or 5 times a power of 10, 64 px or more. */
    step?: number
    /** The first value of the axis. Default: 0, or a lower start. */
    min?: number
    /** The last value of the axis. Default: the highest end, range end, band end or mark. */
    max?: number
    /** The height of a row in px. Default: 32. */
    rowHeight?: number
    /** The width of the column of row titles in px. Default: 280. */
    headerWidth?: number
    /** The name of the column of row titles. Default: the `timeline.items` locale text. */
    itemHeader?: string
    /** The name of the axis, shown above the row titles. Default: the `timeline.axis` locale text. */
    axisLabel?: string
    /** The band in the foot row. */
    band?: TimelineBand
    /** The ID of the selected item: `aria-selected=true` on its bar. */
    selectedId?: string | null
    /** Called when the user clicks a bar, or presses Enter or Space on it. */
    onSelect?: (item: T) => void
    /** The number of rows outside the view on each side. Default: 6. */
    overscan?: number
    /** Locale text that replaces the owner text and the English defaults (ADR 0024). */
    localeText?: LatticeLocaleTextOverride
  }
  Blocks: {
    /** The title of the row of an item. Default: the label of the item. */
    default: [item: T]
  }
}

type Row<T> =
  { kind: 'group'; key: string; label: string } | { kind: 'bar'; key: string; item: T; bar: number }

interface BarView<T> {
  kind: 'bar'
  key: string
  id: string
  item: T
  rowIndex: number
  held: boolean
  label: string
  text: string
  start: number
  end: number
  tone: string | undefined
  critical: boolean
  range: TimelineRange | null
  style: SafeString
  barStyle: SafeString
  rangeStyle: SafeString | null
}

interface GroupView {
  kind: 'group'
  key: string
  rowIndex: number
  label: string
  style: SafeString
}

interface TickView {
  key: number
  label: string
  style: SafeString
}

interface LinkView {
  key: string
  from: string
  to: string
  d: string
}

interface MarkView {
  key: string
  at: number
  label: string
  shape: TimelineMarkShape
  style: SafeString
}

const DEFAULT_SCALE = 24
const DEFAULT_ROW = 32
const DEFAULT_HEADER = 280
const DEFAULT_OVERSCAN = 6
/** The least space in px between two ticks of the default step. */
const MIN_TICK_GAP = 64
/** The space before the first value, so its tick label does not go under the row titles. */
const START_PAD = 16
/** The space after the last value, for the label of a tick or a mark. */
const END_PAD = 48
/** The width of a bar of zero length. */
const MIN_BAR = 6
/** A link turns down this far before the start of the bar that waits. */
const LINK_TURN = 8
/** The most frames that `settled()` waits for a bar to render and take the focus. */
const MAX_FOCUS_FRAMES = 120
/** The keys that move the focus, and the number of bars that each one moves. */
const PAGE = 10

const px = (n: number) => `${n}px`
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
const round = (n: number) => Math.round(n * 100) / 100

/** The index of the bar that a key moves the focus to, or null for another key. */
function keyTarget(key: string, index: number, last: number): number | null {
  switch (key) {
    case 'ArrowDown':
      return Math.min(index + 1, last)
    case 'ArrowUp':
      return Math.max(index - 1, 0)
    case 'PageDown':
      return Math.min(index + PAGE, last)
    case 'PageUp':
      return Math.max(index - PAGE, 0)
    case 'Home':
      return 0
    case 'End':
      return last
    default:
      return null
  }
}

/** The default step: 1, 2 or 5 times a power of 10, at least `MIN_TICK_GAP` px apart. */
export function tickStep(scale: number): number {
  for (let power = 1; power < 1e9; power *= 10) {
    for (const factor of [1, 2, 5]) {
      if (factor * power * scale >= MIN_TICK_GAP) return factor * power
    }
  }
  return 1e9
}

type TimelineParts = LatticeTimeline<TimelineItem>

/** The header row: the title of the items and the axis with its ticks. */
const AxisRow: TOC<{ Args: { timeline: TimelineParts } }> = <template>
  <div class='lt-timeline-head' role='rowgroup'>
    <div class='lt-timeline-row' role='row' aria-rowindex='1'>
      <div class='lt-timeline-corner' role='columnheader'>
        <span {{visuallyHidden}}>{{@timeline.itemHeader}}</span>
        <span class='lt-timeline-axis-label' aria-hidden='true'>{{@timeline.axisLabel}}</span>
      </div>
      <div class='lt-timeline-axis' role='columnheader'>
        <span {{visuallyHidden}}>{{@timeline.axisLabel}}</span>
        {{#each @timeline.tickViews key='key' as |tick|}}
          <span class='lt-timeline-tick' aria-hidden='true' style={{tick.style}}>
            {{tick.label}}
          </span>
        {{/each}}
      </div>
    </div>
  </div>
</template>

/** The lines of the ticks and the links, under the bars. */
const TrackLayer: TOC<{ Args: { timeline: TimelineParts } }> = <template>
  <div class='lt-timeline-layer' aria-hidden='true' style={{@timeline.sizerStyle}}>
    {{#each @timeline.tickViews key='key' as |tick|}}
      <span class='lt-timeline-gridline' style={{tick.style}}></span>
    {{/each}}
    <svg class='lt-timeline-links' style={{@timeline.linkStyle}}>
      <defs>
        <marker
          id={{@timeline.arrowId}}
          viewBox='0 0 6 6'
          refX='6'
          refY='3'
          markerWidth='6'
          markerHeight='6'
          markerUnits='userSpaceOnUse'
          orient='auto'
        >
          <path class='lt-timeline-arrow' d='M0 0 L6 3 L0 6 z' />
        </marker>
      </defs>
      {{#each @timeline.links key='key' as |link|}}
        <path
          class='lt-timeline-link'
          d={{link.d}}
          marker-end={{@timeline.arrowUrl}}
          data-link={{link.key}}
          data-from={{link.from}}
          data-to={{link.to}}
        />
      {{/each}}
    </svg>
  </div>
</template>

/** The row of a bar. The block is the title of the row. */
const BarRow: TOC<{
  Args: { timeline: TimelineParts; view: BarView<TimelineItem> }
  Blocks: { default: [] }
}> = <template>
  <div
    class='lt-timeline-row'
    role='row'
    aria-rowindex={{rowIndex @view.rowIndex}}
    data-row-id={{@view.id}}
    data-held={{if @view.held ''}}
    style={{@view.style}}
  >
    <div class='lt-timeline-title' role='rowheader'>
      {{yield}}
    </div>
    <div
      class='lt-timeline-cell'
      role='gridcell'
      {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
      tabindex={{@timeline.tabIndexFor @view.id}}
      aria-selected={{@timeline.isSelected @view.id}}
      aria-label={{@view.text}}
      data-bar-id={{@view.id}}
      data-start={{@view.start}}
      data-end={{@view.end}}
      data-tone={{@view.tone}}
      data-critical={{if @view.critical ''}}
      {{@timeline.focusOnRender @view.id}}
    >
      <span
        class='lt-timeline-bar'
        aria-hidden='true'
        data-tone={{@view.tone}}
        data-critical={{if @view.critical ''}}
        style={{@view.barStyle}}
      >{{@view.label}}</span>
      {{#if @view.range}}
        <span
          class='lt-timeline-range'
          aria-hidden='true'
          data-from={{@view.range.from}}
          data-to={{@view.range.to}}
          style={{@view.rangeStyle}}
        ></span>
      {{/if}}
    </div>
  </div>
</template>

/** The band at the foot, with its marks. */
const BandRow: TOC<{ Args: { timeline: TimelineParts; band: TimelineBand } }> = <template>
  <div class='lt-timeline-foot' role='rowgroup'>
    <div class='lt-timeline-row' role='row' aria-rowindex={{@timeline.bandRowIndex}}>
      <div class='lt-timeline-title lt-timeline-band-title' role='rowheader'>
        <span class='lt-timeline-band-label'>{{@band.label}}</span>
        {{#if @band.note}}
          <span class='lt-timeline-band-note'>{{@band.note}}</span>
        {{/if}}
      </div>
      <div
        class='lt-timeline-cell lt-timeline-band-cell'
        role='gridcell'
        data-from={{@band.from}}
        data-to={{@band.to}}
      >
        <span class='lt-timeline-band' aria-hidden='true' style={{@timeline.bandStyle}}></span>
        {{#each @timeline.marks key='key' as |mark|}}
          <span
            class='lt-timeline-mark'
            data-shape={{mark.shape}}
            data-at={{mark.at}}
            style={{mark.style}}
          ><span class='lt-timeline-mark-label'>{{mark.label}}</span></span>
        {{/each}}
      </div>
    </div>
  </div>
</template>

export default class LatticeTimeline<T extends TimelineItem> extends Component<
  LatticeTimelineSignature<T>
> {
  /** The ID of the bar with the focus, or the tab stop. It stays rendered. */
  @tracked private _activeId: string | null = null
  /** A bar to focus when its cell renders. */
  private _focusId: string | null = null
  private _scroller: HTMLElement | null = null

  rows = new VirtualizerState<HTMLElement>(this.rowOptions(this.rowList, this.heldIndex))
  ticks = new VirtualizerState<HTMLElement>(this.tickOptions(this.tickCount, this.step))

  /** The locale text of this component (ADR 0024): `@localeText`, then the owner text. */
  @cached get l(): LatticeLocale {
    return latticeLocale(getOwner(this), this.args.localeText)
  }

  /** The timeline for its parts: they do not read the item type `T`. */
  get parts(): TimelineParts {
    return this as unknown as TimelineParts
  }

  get scale() {
    return this.args.scale ?? DEFAULT_SCALE
  }

  get rowHeight() {
    return this.args.rowHeight ?? DEFAULT_ROW
  }

  get headerWidth() {
    return this.args.headerWidth ?? DEFAULT_HEADER
  }

  get overscan() {
    return this.args.overscan ?? DEFAULT_OVERSCAN
  }

  get itemHeader() {
    return this.args.itemHeader ?? this.l.t('timeline.items')
  }

  get axisLabel() {
    return this.args.axisLabel ?? this.l.t('timeline.axis')
  }

  /** The height of the foot row with the band: two lines of text. */
  get footHeight() {
    return this.args.band ? this.rowHeight * 2 : 0
  }

  // The rows ------------------------------------------------------------------------------------

  /** The rows: the bars of each group together, under a group row. Items with no group first. */
  @cached get rowList(): Array<Row<T>> {
    const groups = new Map<string, T[]>()
    const loose: T[] = []
    for (const item of this.args.items) {
      const list = is.string(item.group) ? groups.get(item.group) : loose
      if (list) list.push(item)
      else groups.set(item.group!, [item])
    }
    const rows: Array<Row<T>> = []
    let bar = 0
    const add = (item: T) => rows.push({ kind: 'bar', key: item.id, item, bar: bar++ })
    loose.forEach(add)
    for (const [label, list] of groups) {
      rows.push({ kind: 'group', key: `\u0000group:${label}`, label })
      list.forEach(add)
    }
    return rows
  }

  /** The IDs of the bars, in the order of the rows. */
  @cached get barIds(): string[] {
    const ids: string[] = []
    for (const row of this.rowList) if (row.kind === 'bar') ids.push(row.item.id)
    return ids
  }

  @cached get rowIndexById(): Map<string, number> {
    const map = new Map<string, number>()
    this.rowList.forEach((row, index) => {
      if (row.kind === 'bar') map.set(row.item.id, index)
    })
    return map
  }

  @cached get itemById(): Map<string, T> {
    return new Map(this.args.items.map(item => [item.id, item]))
  }

  /** The tab stop: the active bar, else the first bar. */
  get tabStopId(): string | undefined {
    const active = this._activeId
    return active !== null && this.rowIndexById.has(active) ? active : this.barIds[0]
  }

  /** The row index of the tab stop, which stays rendered out of range, or -1. */
  get heldIndex(): number {
    const id = this.tabStopId
    return id === undefined ? -1 : (this.rowIndexById.get(id) ?? -1)
  }

  // The axis ------------------------------------------------------------------------------------

  @cached get axisMin(): number {
    if (is.number(this.args.min)) return this.args.min
    let min = 0
    for (const item of this.args.items) {
      min = Math.min(min, item.start, item.range?.from ?? 0)
    }
    return min
  }

  @cached get axisMax(): number {
    if (is.number(this.args.max)) return this.args.max
    let max = this.axisMin + 1
    for (const item of this.args.items) {
      max = Math.max(max, item.end, item.range?.to ?? max)
    }
    const band = this.args.band
    if (band) {
      max = Math.max(max, band.to, ...(band.marks ?? []).map(mark => mark.at))
    }
    return max
  }

  get step(): number {
    const step = this.args.step
    return is.number(step) && step > 0 ? step : tickStep(this.scale)
  }

  get tickCount(): number {
    return Math.floor((this.axisMax - this.axisMin) / this.step) + 1
  }

  /** The x of a value in px, from the start of the track. */
  x = (value: number): number => round(START_PAD + (value - this.axisMin) * this.scale)

  get trackWidth(): number {
    return this.x(this.axisMax) + END_PAD
  }

  get rootStyle(): SafeString {
    return htmlSafe(
      `--lt-timeline-row: ${px(this.rowHeight)}; ` +
        `--lt-timeline-header: ${px(this.headerWidth)}; ` +
        `--lt-timeline-track: ${px(this.trackWidth)}; ` +
        `--lt-timeline-foot: ${px(this.footHeight)}`,
    )
  }

  get sizerStyle(): SafeString {
    return htmlSafe(`block-size: ${px(this.rowList.length * this.rowHeight)}`)
  }

  @cached get tickViews(): TickView[] {
    const step = this.step
    return this.ticks.virtualItems.map(virtual => {
      const value = this.axisMin + virtual.index * step
      return {
        key: virtual.index,
        label: this.number(value),
        style: htmlSafe(`inset-inline-start: ${px(this.x(value))}`),
      }
    })
  }

  number(value: number): string {
    return new Intl.NumberFormat(this.l.locale).format(round(value))
  }

  // The virtualizers ----------------------------------------------------------------------------

  private rowOptions(rows: Array<Row<T>>, held: number): VirtualizerStateOptions<HTMLElement> {
    const size = this.rowHeight
    return {
      count: rows.length,
      estimateSize: () => size,
      getItemKey: index => rows[index]?.key ?? index,
      overscan: this.overscan,
      // The rows come after the axis row, which sticks to the top of the scroll element.
      scrollMargin: size,
      scrollPaddingStart: size,
      scrollPaddingEnd: this.footHeight,
      rangeExtractor: (range: Range) => {
        const indexes = defaultRangeExtractor(range)
        if (held < 0 || held >= range.count || indexes.includes(held)) return indexes
        return [...indexes, held].sort((a, b) => a - b)
      },
    }
  }

  private tickOptions(
    count: number,
    step: number,
    rtl = false,
  ): VirtualizerStateOptions<HTMLElement> {
    return {
      horizontal: true,
      // In a right-to-left page, scrollLeft is 0 or less: the core reads it as an offset.
      isRtl: rtl,
      count,
      estimateSize: () => step * this.scale,
      overscan: 2,
      // The track comes after the column of row titles, which sticks to the inline start.
      scrollMargin: this.headerWidth + START_PAD,
    }
  }

  /** The rows of the range, and the held row. */
  @cached get views(): Array<BarView<T> | GroupView> {
    const rows = this.rowList
    const range = this.rows.virtualizer.range
    const active = this.tabStopId
    const height = this.rowHeight
    const views: Array<BarView<T> | GroupView> = []
    for (const virtual of this.rows.virtualItems) {
      const row = rows[virtual.index]
      if (row === undefined || row.key !== virtual.key) continue
      const style = htmlSafe(`transform: translateY(${px(virtual.index * height)})`)
      if (row.kind === 'group') {
        views.push({
          kind: 'group',
          key: row.key,
          rowIndex: virtual.index,
          label: row.label,
          style,
        })
        continue
      }
      const held = row.item.id === active && isOutside(virtual.index, range, this.overscan)
      views.push(this.barView(row.item, { key: row.key, rowIndex: virtual.index, held, style }))
    }
    return views
  }

  /** The view of a bar: `place` is its row. */
  private barView(
    item: T,
    place: Pick<BarView<T>, 'key' | 'rowIndex' | 'held' | 'style'>,
  ): BarView<T> {
    const left = this.x(item.start)
    const width = Math.max(this.x(item.end) - left, MIN_BAR)
    const label = item.label ?? item.id
    const span = { start: round(item.start), end: round(item.end) }
    const description = item.description ?? this.l.t('timeline.span', span)
    return {
      ...place,
      kind: 'bar',
      id: item.id,
      item,
      label,
      text: this.l.t('timeline.bar', { label, description }),
      start: item.start,
      end: item.end,
      tone: item.tone,
      critical: item.critical === true,
      range: item.range ?? null,
      barStyle: htmlSafe(`inset-inline-start: ${px(left)}; inline-size: ${px(width)}`),
      rangeStyle: item.range ? this.spanStyle(item.range) : null,
    }
  }

  /** The style of a line from one value to another on the track. */
  private spanStyle({ from, to }: TimelineRange): SafeString {
    const left = this.x(from)
    return htmlSafe(
      `inset-inline-start: ${px(left)}; inline-size: ${px(Math.max(this.x(to) - left, 0))}`,
    )
  }

  isSelected = (id: string) => (this.args.selectedId === id ? 'true' : 'false')

  tabIndexFor = (id: string) => (id === this.tabStopId ? 0 : -1)

  // The links -----------------------------------------------------------------------------------

  /** The first and the last row of the range, with the overscan. */
  get renderedSpan(): [number, number] {
    const items = this.rows.virtualItems
    if (items.length === 0) return [0, -1]
    return [items[0]!.index, items[items.length - 1]!.index]
  }

  /** The top of the link layer in px, and its height: only the rendered rows. */
  get linkBox(): { top: number; height: number } {
    const [first, last] = this.renderedSpan
    const height = this.rowHeight
    return { top: first * height, height: Math.max(last - first + 1, 0) * height }
  }

  get linkStyle(): SafeString {
    const box = this.linkBox
    return htmlSafe(`inset-block-start: ${px(box.top)}; block-size: ${px(box.height)}`)
  }

  /**
   * A link for each blocker of each bar, when its two rows are around the rendered rows. Rows
   * have one height, so a row that does not render still has a known place.
   */
  @cached get links(): LinkView[] {
    const links: LinkView[] = []
    for (const row of this.rowList) {
      if (row.kind !== 'bar') continue
      for (const id of row.item.after ?? []) {
        const link = this.linkTo(row.item, id)
        if (link) links.push(link)
      }
    }
    return links
  }

  /** The link from a blocker to a bar, or undefined when it is not around the rendered rows. */
  private linkTo(item: T, blockerId: string): LinkView | undefined {
    const [first, last] = this.renderedSpan
    const blocker = this.itemById.get(blockerId)
    const from = this.rowIndexById.get(blockerId)
    const to = this.rowIndexById.get(item.id)!
    if (blocker === undefined || from === undefined) return undefined
    if (Math.max(from, to) < first || Math.min(from, to) > last) return undefined
    const height = this.rowHeight
    const y = (index: number) => round(index * height + height / 2 - this.linkBox.top)
    const x2 = this.x(item.start)
    const turn = round(x2 - LINK_TURN)
    return {
      key: `${blockerId} ${item.id}`,
      from: blockerId,
      to: item.id,
      d: `M${this.x(blocker.end)} ${y(from)} H${turn} V${y(to)} H${x2}`,
    }
  }

  get arrowId() {
    return `${guidFor(this)}-arrow`
  }

  get arrowUrl() {
    return `url(#${this.arrowId})`
  }

  // The band ------------------------------------------------------------------------------------

  get bandStyle(): SafeString | null {
    const band = this.args.band
    return band ? this.spanStyle(band) : null
  }

  @cached get marks(): MarkView[] {
    return (this.args.band?.marks ?? []).map((mark, index) => ({
      key: `${index}`,
      at: mark.at,
      label: mark.label,
      shape: mark.shape ?? 'line',
      style: htmlSafe(`inset-inline-start: ${px(this.x(mark.at))}`),
    }))
  }

  /** The `aria-rowindex` of the band row: after the axis row and the rows. */
  get bandRowIndex() {
    return this.rowList.length + 2
  }

  get rowCount() {
    return this.rowList.length + 1 + (this.args.band ? 1 : 0)
  }

  // Focus and keys ------------------------------------------------------------------------------

  private cellOf(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element ? target.closest<HTMLElement>('[data-bar-id]') : null
  }

  onKeyDown = (event: KeyboardEvent) => {
    const cell = this.cellOf(event.target)
    const id = cell?.dataset['barId']
    if (!cell || id === undefined) return
    const index = this.barIds.indexOf(id)
    if (index < 0) return
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      this.select(id)
      return
    }
    const next = keyTarget(event.key, index, this.barIds.length - 1)
    if (next === null) return
    event.preventDefault()
    this.activate(this.barIds[next]!)
  }

  onClick = (event: MouseEvent) => {
    const id = this.cellOf(event.target)?.dataset['barId']
    if (id === undefined) return
    this.activate(id)
    this.select(id)
  }

  onFocusIn = (event: FocusEvent) => {
    const id = this.cellOf(event.target)?.dataset['barId']
    if (id !== undefined && id !== this._activeId) this._activeId = id
  }

  private select(id: string) {
    const item = this.itemById.get(id)
    if (item) this.args.onSelect?.(item)
  }

  /** Moves the focus and the tab stop to a bar. A bar that does not render scrolls in first. */
  private activate(id: string) {
    this._activeId = id
    const cell = this.cellElement(id)
    if (cell) {
      this.focusCell(cell, id)
      return
    }
    this._focusId = id
    const index = this.rowIndexById.get(id)
    if (index !== undefined) this.rows.virtualizer.scrollToIndex(index, { align: 'auto' })
    void waitForPromise(this.focusLanding())
  }

  /** Waits until the cell of `_focusId` renders and takes the focus, or the frames run out. */
  private async focusLanding(): Promise<void> {
    for (let frame = 0; frame < MAX_FOCUS_FRAMES; frame++) {
      if (this._focusId === null || this.isDestroying) return
      await nextFrame()
    }
  }

  private cellElement(id: string): HTMLElement | null {
    return this._scroller?.querySelector<HTMLElement>(`[data-bar-id="${CSS.escape(id)}"]`) ?? null
  }

  /** Focus a cell, and scroll its row and its bar into the view. */
  private focusCell(cell: HTMLElement, id: string) {
    cell.focus({ preventScroll: true })
    const scroller = this._scroller
    const item = this.itemById.get(id)
    const index = this.rowIndexById.get(id)
    if (!scroller || !item || index === undefined) return
    this.rows.virtualizer.scrollToIndex(index, { align: 'auto' })
    // shortcut: the bar scrolls into the view only in a left-to-right page; in a right-to-left
    // page, scrollLeft counts from the right, and the row scrolls into the view only.
    if (isRTL(scroller)) return
    const left = this.x(item.start)
    const right = Math.max(this.x(item.end), left + MIN_BAR)
    const view = scroller.clientWidth - this.headerWidth
    if (left < scroller.scrollLeft) scroller.scrollLeft = Math.max(left - LINK_TURN * 2, 0)
    else if (right > scroller.scrollLeft + view) scroller.scrollLeft = right - view + LINK_TURN * 2
  }

  // Modifiers -----------------------------------------------------------------------------------

  /** Give the virtualizers the current rows and axis. It runs after render, never during it. */
  sync = modifier(
    (
      el: HTMLElement,
      [rows, held, count, step]: [Array<Row<T>>, number, number, number, number, number, number],
    ) => {
      this.rows.setOptions(this.rowOptions(rows, held))
      this.ticks.setOptions(this.tickOptions(count, step, isRTL(el)))
    },
  )

  setup = modifier((scroller: HTMLElement) => {
    this._scroller = scroller
    const doc = scroller.ownerDocument
    const onPointerDown = () => (this._pointerDownAt = performance.now())
    doc.addEventListener('pointerdown', onPointerDown, { capture: true })
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, { capture: true })
      this._scroller = null
    }
  })

  /** The time of the last pointer press on the page, to tell a click-out from a DOM move. */
  private _pointerDownAt = -Infinity

  /**
   * A keyed `{{#each}}` moves the focused row in the DOM when the rows before it change, and the
   * browser then blurs it with no `relatedTarget`. After the render, give the focus back to the
   * tab stop. A blur from a pointer press, or to outside the page, is a real blur. The grid
   * keeps its tab stop when the focus leaves it.
   */
  onFocusOut = (event: FocusEvent) => {
    if (event.relatedTarget !== null) return
    const pressed = performance.now() - this._pointerDownAt < 500
    const id = this.tabStopId
    queueMicrotask(() => {
      if (pressed || id === undefined || this.isDestroying || !document.hasFocus()) return
      const active = document.activeElement
      if (active && active !== document.body) return
      this.cellElement(id)?.focus({ preventScroll: true })
    })
  }

  /** Focus a cell that renders after a key moved the focus to it. */
  focusOnRender = modifier((cell: HTMLElement, [id]: [string]) => {
    if (this._focusId !== id) return
    this._focusId = null
    this.focusCell(cell, id)
  })

  <template>
    <div class='lt-timeline-root' style={{this.rootStyle}}>
      <div
        class='lt-timeline'
        role='grid'
        aria-label={{@label}}
        aria-rowcount={{this.rowCount}}
        aria-colcount='2'
        aria-readonly='true'
        data-bar-count={{this.barIds.length}}
        {{on 'keydown' this.onKeyDown}}
        {{on 'click' this.onClick}}
        {{on 'focusin' this.onFocusIn}}
        {{on 'focusout' this.onFocusOut}}
        ...attributes
      >
        <div
          class='lt-timeline-scroller'
          {{VirtualScroll this.rows}}
          {{VirtualScroll this.ticks}}
          {{this.setup}}
          {{this.sync
            this.rowList
            this.heldIndex
            this.tickCount
            this.step
            this.scale
            this.rowHeight
            this.headerWidth
          }}
        >
          <AxisRow @timeline={{this.parts}} />
          <TrackLayer @timeline={{this.parts}} />
          {{! eslint-disable-next-line ember/template-require-context-role -- The grid is the parent of the scroller. }}
          <div class='lt-timeline-body' role='rowgroup' style={{this.sizerStyle}}>
            {{#each this.views key='key' as |view|}}
              {{#if (isGroup view)}}
                <div
                  class='lt-timeline-row lt-timeline-group-row'
                  role='row'
                  aria-rowindex={{rowIndex view.rowIndex}}
                  style={{view.style}}
                >
                  <div class='lt-timeline-group' role='rowheader' aria-colspan='2'>
                    {{view.label}}
                  </div>
                </div>
              {{else if (isBar view)}}
                <BarRow @timeline={{this.parts}} @view={{view}}>
                  {{#if (has-block)}}
                    {{yield view.item}}
                  {{else}}
                    {{view.label}}
                  {{/if}}
                </BarRow>
              {{/if}}
            {{/each}}
          </div>
          {{#if @band}}
            <BandRow @timeline={{this.parts}} @band={{@band}} />
          {{/if}}
        </div>
      </div>
    </div>
  </template>
}

function isGroup<T>(view: BarView<T> | GroupView): view is GroupView {
  return view.kind === 'group'
}

function isBar<T>(view: BarView<T> | GroupView): view is BarView<T> {
  return view.kind === 'bar'
}

/** The `aria-rowindex` of a row: after the axis row. */
function rowIndex(index: number) {
  return index + 2
}
