// LatticeList: the List surface (docs/prd/2026-12-01-m3-list-board-contract/index.html, section 1). Items are measured
// after render. Each item is keyed by its ID, so it keeps its element while it is in range, and
// the active item stays rendered (held) when it leaves the range (ADR 0002, amendment 1). An item
// that keeps its place keeps its view object, and a handle scrolls to an item (ADR 0030).
import Component from '@glimmer/component'
import { cached, tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { registerDestructor } from '@ember/destroyable'
import type Owner from '@ember/owner'
import { getOwner } from '@ember/owner'
import { guidFor } from '@ember/object/internals'
import { htmlSafe } from '@ember/template'
import type { SafeString } from '@ember/template'
import { buildWaiter, waitForPromise } from '@ember/test-waiters'
import { modifier } from 'ember-modifier'
import is from '@sindresorhus/is'
import { latticeLocale } from '@ember-lattice/core'
import type { LatticeLocale, LatticeLocaleTextOverride } from '@ember-lattice/core'
import { VirtualScroll, VirtualizerState, defaultRangeExtractor } from '@ember-lattice/virtual'
import type { Range, VirtualizerStateOptions } from '@ember-lattice/virtual'
import { Typeahead, getNextMatch, isTypeaheadKey } from '@ember-joinery/primitives/typeahead'
import { isOutside } from '../virtual-range.ts'
import { ListHandle } from './list-handle.ts'
import type { ListScrollOptions, ListUserScroll } from './list-handle.ts'

export type ListRole = 'list' | 'feed' | 'listbox'

/** The source of `@table`: only its row model is read. */
export interface ListTable<T> {
  getRowModel(): { rows: ReadonlyArray<T> }
}

export interface LatticeListSignature<T> {
  Element: HTMLDivElement
  Args: {
    /** The items. Give this or `@table`. */
    items?: ReadonlyArray<T>
    /** A Lattice table: the list shows the rows of its row model. */
    table?: ListTable<T>
    /** The accessible name of the list. */
    label: string
    /** `list` (default), `feed` or `listbox`. */
    role?: ListRole
    /** The ID of an item. Required with `@items`. Default for table rows: `row.id`. */
    getItemId?: (item: T) => string
    /**
     * The estimated item height in px, before the item is measured. A function gives the estimate
     * of each item: `(item, index) => px`. Default: 48.
     */
    estimateSize?: number | ((item: T, index: number) => number)
    /** The number of items outside the view on each side. Default: 4. */
    overscan?: number
    /** Listbox only: the IDs of the selected items. */
    selection?: ReadonlySet<string>
    /** Listbox only: called with the new selection. The list does not keep it. */
    onSelectionChange?: (selection: Set<string>) => void
    /** Listbox only: more than one item can be selected. */
    multiselect?: boolean
    /** The number of lanes. More than 1: masonry, each item goes to the shortest lane. */
    lanes?: number
    /** `rows` (default), or `cards`: equal-width cards, with the lanes from the width. */
    layout?: 'rows' | 'cards'
    /** The smallest card width in px, for `cards`. Default: 240. */
    minCardWidth?: number
    /** `start` (default) or `end`: `end` starts at the bottom and stays there (chat). */
    anchor?: 'start' | 'end'
    /** Called when the end of the list comes into range. One call at a time. */
    onLoadMore?: () => unknown
    /** Called when the start of the list comes into range. One call at a time. */
    onLoadPrevious?: () => unknown
    /** Locale text that replaces the owner text and the English defaults for this list (ADR 0024). */
    localeText?: LatticeLocaleTextOverride
    /** A handle from `LatticeList.handle()`. A program scrolls to an item with it (ADR 0030). */
    handle?: ListHandle
    /**
     * Called when a scroll of the user starts and when it ends, with the first item in the view.
     * A scroll of `@handle`, a key of the list and a correction of the list do not call it.
     */
    onUserScroll?: (scroll: ListUserScroll) => void
  }
  Blocks: { default: [item: T, index: number] }
}

/** The items and the layout that the virtualizer gets. */
interface ListLayout<T> {
  items: ReadonlyArray<T>
  ids: ReadonlyArray<string>
  estimate: number | ((item: T, index: number) => number)
  /** The index of the item that stays rendered out of range, or -1. */
  held: number
  lanes: number
}

interface ItemView<T> {
  id: string
  item: T
  index: number
  held: boolean
  lane: number | undefined
  style: SafeString
  /** The start in px and the number of lanes of the style. */
  start: number
  lanes: number
}

/**
 * The views of the last render of a list, by item ID (ADR 0030). It is a memo, not tracked
 * state: the `views` getter reads it and replaces it, and no render reads it.
 */
class ViewMemo<V> {
  #views = new Map<string, V>()

  get(id: string): V | undefined {
    return this.#views.get(id)
  }

  replace(views: Map<string, V>): void {
    this.#views = views
  }
}

/**
 * With `@onUserScroll`, `settled()` waits while the user scrolls the list, until the list has
 * called it at the end of the scroll. A list with no `@onUserScroll` does not make it wait.
 */
const userScrollWaiter = buildWaiter('@ember-lattice/ember:list-user-scroll')
/** The most frames that `settled()` waits for a scroll of the handle to land. */
const MAX_LANDING_FRAMES = 600
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))

const DEFAULT_ESTIMATE = 48
const DEFAULT_OVERSCAN = 4
const DEFAULT_MIN_CARD_WIDTH = 240
const ITEM_ROLE = { list: 'listitem', feed: 'article', listbox: 'option' } as const

const px = (n: number) => `${n}px`

type ItemPlace = Omit<ItemView<unknown>, 'style'>

const samePlace = (a: ItemPlace, b: ItemPlace) =>
  a.item === b.item &&
  a.index === b.index &&
  a.held === b.held &&
  a.lane === b.lane &&
  a.start === b.start &&
  a.lanes === b.lanes

const placeStyle = ({ start, lane, lanes }: ItemPlace) =>
  htmlSafe(
    `transform: translateY(${px(start)})` +
      (lane === undefined
        ? ''
        : `; inline-size: calc(100% / ${lanes}); inset-inline-start: calc(100% * ${lane} / ${lanes})`),
  )

/** The index that a listbox key moves to, or null for another key. */
function listboxTarget(key: string, index: number, last: number): number | null {
  switch (key) {
    case 'ArrowDown':
      return Math.min(index + 1, last)
    case 'ArrowUp':
      return Math.max(index - 1, 0)
    case 'Home':
      return 0
    case 'End':
      return last
    default:
      return null
  }
}

const isSelectAll = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a'
const inc = (n: number) => n + 1

export default class LatticeList<T> extends Component<LatticeListSignature<T>> {
  /** A new handle for `@handle`: a program scrolls to an item with it (ADR 0030). */
  static handle = () => new ListHandle()

  /** The ID of the item with the focus, or the listbox tab stop. It stays rendered. */
  @tracked private _activeId: string | null = null

  state = new VirtualizerState<HTMLElement>(
    this.options({
      items: this.items,
      ids: this.ids,
      estimate: this.estimate,
      held: -1,
      lanes: this.lanes,
    }),
  )

  /** The width of the scroller, for the `cards` layout. */
  @tracked private _width = 0

  /** A load call is in progress at this edge. */
  @tracked loadingStart = false
  @tracked loadingEnd = false

  private typeahead = new Typeahead()
  private _edgeCheckQueued = false
  /** False until a chat list has reached the bottom once: no load before that. */
  private _ready = this.args.anchor !== 'end'
  private _root: HTMLElement | null = null
  /** An item to focus when its element renders. */
  private _focusId: string | null = null

  /** The waiter token while the user scrolls, so that `settled()` waits for the end. */
  private _userScrollToken: unknown = null

  constructor(owner: Owner, args: LatticeListSignature<T>['Args']) {
    super(owner, args)
    registerDestructor(this, () => {
      this.typeahead.dispose()
      this.endUserScrollWait()
    })
  }

  /** The locale text of this component (ADR 0024): `@localeText`, then the owner text. */
  @cached get l(): LatticeLocale {
    return latticeLocale(getOwner(this), this.args.localeText)
  }

  get role(): ListRole {
    return this.args.role ?? 'list'
  }

  get itemRole() {
    return ITEM_ROLE[this.role]
  }

  get estimate(): number | ((item: T, index: number) => number) {
    return this.args.estimateSize ?? DEFAULT_ESTIMATE
  }

  get layout() {
    return this.args.layout ?? 'rows'
  }

  get isCards() {
    return this.layout === 'cards'
  }

  get lanes() {
    if (this.layout === 'cards') {
      const min = this.args.minCardWidth ?? DEFAULT_MIN_CARD_WIDTH
      return Math.max(1, Math.floor(this._width / min))
    }
    return Math.max(1, Math.floor(this.args.lanes ?? 1))
  }

  get overscan() {
    return this.args.overscan ?? DEFAULT_OVERSCAN
  }

  @cached get items(): ReadonlyArray<T> {
    return this.args.items ?? this.args.table?.getRowModel().rows ?? []
  }

  idOf(item: T): string {
    if (this.args.getItemId) return this.args.getItemId(item)
    if (is.object(item)) {
      const id: unknown = Reflect.get(item, 'id')
      if (is.string(id)) return id
    }
    throw new Error('LatticeList: give @getItemId, or items with a string `id`.')
  }

  @cached get ids(): ReadonlyArray<string> {
    return this.items.map(item => this.idOf(item))
  }

  @cached get indexById(): Map<string, number> {
    return new Map(this.ids.map((id, index) => [id, index]))
  }

  /** The listbox tab stop: the active option, else the first option. */
  get tabStopId(): string | undefined {
    const active = this._activeId
    return active !== null && this.indexById.has(active) ? active : this.ids[0]
  }

  /** The index of the item that stays rendered out of range (the focus or the tab stop), or -1. */
  get heldIndex() {
    const id = this.role === 'listbox' ? this.tabStopId : this._activeId
    return id === null || id === undefined ? -1 : (this.indexById.get(id) ?? -1)
  }

  get multiselect() {
    return this.role === 'listbox' && this.args.multiselect === true
  }

  tabIndexFor = (id: string) => {
    if (this.role === 'feed') return 0
    if (this.role === 'listbox') return id === this.tabStopId ? 0 : -1
    return undefined
  }

  selectedFor = (id: string) => {
    if (this.role !== 'listbox') return undefined
    return this.args.selection?.has(id) ? 'true' : 'false'
  }

  private options({
    items,
    ids,
    estimate,
    held,
    lanes,
  }: ListLayout<T>): VirtualizerStateOptions<HTMLElement> {
    return {
      count: ids.length,
      estimateSize: is.function(estimate)
        ? index => {
            const item = items[index]
            return item === undefined ? DEFAULT_ESTIMATE : estimate(item, index)
          }
        : () => estimate,
      // A new function on each change: the virtualizer finds the keys of a prepend with it.
      getItemKey: index => ids[index] ?? index,
      overscan: this.overscan,
      lanes,
      // The shortest lane by the measured heights, not by the estimates.
      laneAssignmentMode: 'measured',
      // The key anchor of the core: a prepend keeps the view still.
      anchorTo: 'end',
      // A chat stays at the bottom when items arrive, unless the user has scrolled up.
      followOnAppend: this.args.anchor === 'end',
      scrollEndThreshold: 2,
      // Not during render: the check runs in a microtask, and a load call writes tracked state.
      onChange: () => this.queueEdgeCheck(),
      onUserScrollChange: (_instance, scrolling) => this.userScrollChanged(scrolling),
      rangeExtractor: (range: Range) => {
        const indexes = defaultRangeExtractor(range)
        if (held < 0 || held >= range.count || indexes.includes(held)) return indexes
        return [...indexes, held].sort((a, b) => a - b)
      },
    }
  }

  /**
   * The views of the last render, by item ID. An item with the same item, index, place and lane
   * keeps its view object, so Glimmer does not render its block again on a scroll (ADR 0030).
   */
  private viewMemo = new ViewMemo<ItemView<T>>()

  @cached get views(): Array<ItemView<T>> {
    const virtualizer = this.state.virtualizer
    const items = this.state.virtualItems
    const range = virtualizer.range
    const active = this.role === 'listbox' ? this.tabStopId : this._activeId
    const lanes = this.lanes
    const reach = this.overscan * lanes
    const next = new Map<string, ItemView<T>>()
    const views: Array<ItemView<T>> = []
    for (const virtual of items) {
      // The key, not the index: the first render after a change to the items still has the
      // old layout, and its indexes point to other items.
      const id = String(virtual.key)
      const index = this.indexById.get(id)
      if (index === undefined) continue
      const held = id === active && isOutside(virtual.index, range, reach)
      const view = this.viewAt({
        id,
        item: this.items[index] as T,
        index,
        held,
        lane: lanes > 1 ? virtual.lane : undefined,
        start: virtual.start,
        lanes,
      })
      next.set(id, view)
      views.push(view)
    }
    this.viewMemo.replace(next)
    return views
  }

  /** The view of the last render when its item has the same place, else a new view. */
  private viewAt(place: Omit<ItemView<T>, 'style'>): ItemView<T> {
    const old = this.viewMemo.get(place.id)
    return old && samePlace(old, place) ? old : { ...place, style: placeStyle(place) }
  }

  // The handle and the scroll of the user (ADR 0030) ------------------------------------------

  /** True while the user scrolls the list (`ListHandle.isUserScrolling`). */
  get isUserScrolling(): boolean {
    return this.state.virtualizer.isUserScrolling
  }

  /**
   * Scrolls an item into the view (`ListHandle.scrollToItem`). The core corrects the target in
   * the next frames, while it measures the items, and a scroll of the user stops it. `settled()`
   * waits until the scroll lands.
   */
  scrollToItem(id: string, { align = 'start', behavior = 'auto' }: ListScrollOptions): boolean {
    const index = this.indexById.get(id)
    if (index === undefined) return false
    const virtualizer = this.state.virtualizer
    // A call right after a change of the items comes before the `sync` modifier: give the
    // virtualizer the current items first, so that the index points to the item.
    if (
      virtualizer.options.count !== this.ids.length ||
      virtualizer.options.getItemKey(index) !== id
    ) {
      this.state.setOptions(
        this.options({
          items: this.items,
          ids: this.ids,
          estimate: this.estimate,
          held: this.heldIndex,
          lanes: this.lanes,
        }),
      )
    }
    virtualizer.scrollToIndex(index, { align, behavior })
    void waitForPromise(this.landing())
    return true
  }

  /** Waits while the scroll command runs: until it lands, the user takes over, or 5 s pass. */
  private async landing(): Promise<void> {
    const virtualizer = this.state.virtualizer
    for (let frame = 0; frame < MAX_LANDING_FRAMES; frame++) {
      if (!virtualizer.hasScrollCommand || this.isDestroying) return
      await nextFrame()
    }
  }

  /** The core says that the user starts or ends a scroll. It can come in a render. */
  private userScrollChanged(scrolling: boolean) {
    // No listener: no call, and no wait in `settled()` (a harness scroll stays fast).
    if (!this.args.onUserScroll && this._userScrollToken === null) return
    if (scrolling) this._userScrollToken ??= userScrollWaiter.beginAsync()
    queueMicrotask(() => {
      if (!this.isDestroying) this.args.onUserScroll?.({ scrolling, ...this.firstInView() })
      if (!scrolling) this.endUserScrollWait()
    })
  }

  private endUserScrollWait() {
    if (this._userScrollToken === null) return
    userScrollWaiter.endAsync(this._userScrollToken)
    this._userScrollToken = null
  }

  /** The first item, in index order, whose box ends below the top of the view. */
  private firstInView(): { firstId: string | undefined; firstIndex: number } {
    const virtualizer = this.state.virtualizer
    const top = virtualizer.scrollOffset ?? 0
    const first = virtualizer.getVirtualItems().find(item => item.end > top + 1)
    const id = first === undefined ? undefined : String(first.key)
    return { firstId: id, firstIndex: id === undefined ? -1 : (this.indexById.get(id) ?? -1) }
  }

  get busy() {
    return this.loadingStart || this.loadingEnd
  }

  // Load more and load previous ---------------------------------------------------------------

  private queueEdgeCheck() {
    if (this._edgeCheckQueued) return
    this._edgeCheckQueued = true
    queueMicrotask(() => {
      this._edgeCheckQueued = false
      if (!this.isDestroying) this.checkEdges()
    })
  }

  /**
   * Call a load function when its edge is in the rendered range. It runs only on a range change,
   * so a load that adds no items is not called again until the range changes.
   */
  private checkEdges() {
    if (!this._ready) {
      if (!this.state.virtualizer.isAtEnd()) return
      this._ready = true
    }
    const range = this.state.virtualizer.range
    const count = this.ids.length
    const reach = this.overscan
    if (count === 0 || (range && range.endIndex + reach >= count - 1)) this.load('end')
    if (count > 0 && range && range.startIndex - reach <= 0) this.load('start')
  }

  private load(edge: 'start' | 'end') {
    const fn = edge === 'end' ? this.args.onLoadMore : this.args.onLoadPrevious
    const loading = edge === 'end' ? this.loadingEnd : this.loadingStart
    if (!fn || loading) return
    this.setLoading(edge, true)
    let result: unknown
    try {
      result = fn()
    } catch (error) {
      // A throw ends the load, as a reject does. The app still gets its error.
      result = Promise.reject(error)
    }
    void Promise.resolve(result).finally(() => {
      if (!this.isDestroying) this.setLoading(edge, false)
    })
  }

  private setLoading(edge: 'start' | 'end', value: boolean) {
    if (edge === 'end') this.loadingEnd = value
    else this.loadingStart = value
  }

  get sizerStyle() {
    return htmlSafe(`block-size: ${px(this.state.totalSize)}`)
  }

  // Modifiers -------------------------------------------------------------------------------

  /** Give the virtualizer the current items. It runs after render, never during it. */
  sync = modifier(
    (
      _el: HTMLElement,
      [items, ids, estimate, held, lanes]: [
        ReadonlyArray<T>,
        ReadonlyArray<string>,
        number | ((item: T, index: number) => number),
        number,
        number,
      ],
    ) => {
      this.state.setOptions(this.options({ items, ids, estimate, held, lanes }))
    },
  )

  /**
   * Attach `@handle`. The modifier installs in the render transaction: the handle attaches after
   * it, so that a call that waits for the list can write tracked state.
   */
  attachHandle = modifier((_el: HTMLElement, [handle]: [ListHandle | undefined]) => {
    if (!handle) return
    let detach: (() => void) | undefined
    let gone = false
    void waitForPromise(
      Promise.resolve().then(() => {
        if (!gone && !this.isDestroying) detach = handle.attach(this)
      }),
    )
    return () => {
      gone = true
      detach?.()
    }
  })

  /** The `cards` layout: read the width of the scroller when it changes. */
  observeWidth = modifier((scroller: HTMLElement, [cards]: [boolean]) => {
    if (!cards) return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0
      if (width !== this._width) this._width = width
    })
    observer.observe(scroller)
    return () => observer.disconnect()
  })

  /** A chat list starts at the bottom. */
  startAtEnd = modifier(() => {
    if (this.args.anchor === 'end') this.state.virtualizer.scrollToEnd()
  })

  /** Measure an item element (ResizeObserver, through the virtualizer). */
  // The index is an argument so that the modifier runs again when the item moves.
  measure = modifier((el: HTMLElement, [id]: [string, number]) => {
    const virtualizer = this.state.virtualizer
    const run = () => {
      if (!el.isConnected) return
      const index = Number(el.dataset['index'])
      // Before the sync modifier runs, the virtualizer can still have the old keys.
      if (virtualizer.options.getItemKey(index) === id) virtualizer.measureElement(el)
    }
    if (virtualizer.options.getItemKey(Number(el.dataset['index'])) === id) run()
    else queueMicrotask(run)
    if (this.role === 'feed') this.labelArticle(el, id)
    if (this._focusId === id) {
      this._focusId = null
      el.focus({ preventScroll: true })
    }
    return () => virtualizer.measureElement(null)
  })

  /**
   * A feed article is labelled by its title, when the item marks one with `data-lt-item-title`.
   * shortcut: read when the item renders; a title that the item adds later is not seen.
   */
  private labelArticle(el: HTMLElement, id: string) {
    const title = el.querySelector<HTMLElement>('[data-lt-item-title]')
    if (!title) return el.removeAttribute('aria-labelledby')
    if (!title.id) title.id = `${guidFor(this)}-title-${id}`
    el.setAttribute('aria-labelledby', title.id)
  }

  // Focus -----------------------------------------------------------------------------------

  setup = modifier((root: HTMLElement) => {
    this._root = root
    const doc = root.ownerDocument
    const onPointerDown = () => (this._pointerDownAt = performance.now())
    doc.addEventListener('pointerdown', onPointerDown, { capture: true })
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, { capture: true })
      this._root = null
    }
  })

  /** The time of the last pointer press on the page, to tell a click-out from a DOM move. */
  private _pointerDownAt = -Infinity

  /**
   * A keyed `{{#each}}` moves the focused item in the DOM when the items before it change, and
   * the browser then blurs it with no `relatedTarget`. After the render, give the focus back to
   * the active item. A blur from a pointer press, or to outside the page, is a real blur.
   * shortcut: as in the Grid, a script call of `blur()` on an item also gets the focus back.
   */
  onFocusOut = (event: FocusEvent) => {
    const to = event.relatedTarget
    // The focus left the list: a list or feed item is no longer held. The listbox keeps its tab stop.
    if (to instanceof Node && !this._root?.contains(to) && this.role !== 'listbox') {
      this._activeId = null
    }
    if (to !== null) return
    const pressed = performance.now() - this._pointerDownAt < 500
    const id = this._activeId
    const lost = event.target
    queueMicrotask(() => {
      const active = document.activeElement
      if (pressed || id === null || !document.hasFocus()) return
      if (active && active !== document.body) return
      // The element that lost the focus (a control in the item) if it is still in the list.
      const target =
        lost instanceof HTMLElement && lost.isConnected && this._root?.contains(lost)
          ? lost
          : this.itemElement(id)
      target?.focus({ preventScroll: true })
    })
  }

  private itemElement(id: string) {
    return (
      this._root?.querySelector<HTMLElement>(`.lt-list-item[data-item-id="${CSS.escape(id)}"]`) ??
      null
    )
  }

  private itemOf(target: EventTarget | null): { el: HTMLElement; index: number } | null {
    if (!(target instanceof Element)) return null
    const el = target.closest<HTMLElement>('.lt-list-item')
    const index = this.indexById.get(el?.dataset['itemId'] ?? '')
    if (!el || index === undefined || !this._root?.contains(el)) return null
    return { el, index }
  }

  /** Make an item active, scroll it into view, and focus it after the render. */
  private activate(index: number) {
    const id = this.ids[index]
    if (id === undefined) return
    this._activeId = id
    this.state.virtualizer.scrollToIndex(index, { align: 'auto' })
    const el = this.itemElement(id)
    // An item out of range renders after this (it is held); the item modifier focuses it then.
    if (el) el.focus({ preventScroll: true })
    else this._focusId = id
  }

  private select(id: string, mode: 'only' | 'toggle' | 'add') {
    let next: Set<string>
    if (mode === 'only') {
      next = new Set([id])
    } else {
      next = new Set(this.args.selection)
      if (mode === 'toggle' && next.has(id)) next.delete(id)
      else next.add(id)
    }
    this.args.onSelectionChange?.(next)
  }

  onKeyDown = (event: KeyboardEvent) => {
    const found = this.itemOf(event.target)
    if (!found || found.el !== event.target) return
    if (this.role === 'listbox') this.listboxKey(event, found.index)
    if (this.role === 'feed') this.feedKey(event, found.index)
  }

  /** The APG feed keys: PageDown and PageUp move to the next and the previous article. */
  private feedKey(event: KeyboardEvent, index: number) {
    const step = event.key === 'PageDown' ? 1 : event.key === 'PageUp' ? -1 : 0
    const next = index + step
    if (step === 0 || next < 0 || next >= this.ids.length) return
    event.preventDefault()
    this.activate(next)
  }

  /** The APG listbox keys. */
  private listboxKey(event: KeyboardEvent, index: number) {
    const id = this.ids[index] ?? ''
    if (this.multiselect && isSelectAll(event)) {
      event.preventDefault()
      this.args.onSelectionChange?.(new Set(this.ids))
    } else if (event.key === ' ' && !this.typeahead.isTyping) {
      event.preventDefault()
      this.select(id, this.multiselect ? 'toggle' : 'only')
    } else if (isTypeaheadKey(event)) {
      event.preventDefault()
      this.typeaheadKey(event.key, this.itemElement(id) ?? undefined)
    } else {
      this.moveKey(event, index)
    }
  }

  /** The arrows, Home and End move the active option. With Shift, they also select it. */
  private moveKey(event: KeyboardEvent, index: number) {
    const next = listboxTarget(event.key, index, this.ids.length - 1)
    if (next === null) return
    event.preventDefault()
    this.activate(next)
    const nextId = this.ids[next]
    if (event.shiftKey && this.multiselect && nextId !== undefined) this.select(nextId, 'add')
  }

  /**
   * shortcut: typeahead searches the rendered options only (their text is in the DOM); add an
   * item text argument if a search must reach items out of range.
   */
  private typeaheadKey(key: string, current: HTMLElement | undefined) {
    const options = [...(this._root?.querySelectorAll<HTMLElement>('.lt-list-item') ?? [])].sort(
      (a, b) => Number(a.dataset['index']) - Number(b.dataset['index']),
    )
    const match = getNextMatch(
      options,
      this.typeahead.type(key),
      current,
      el => el.textContent?.trim() ?? '',
    )
    const index = this.indexById.get(match?.dataset['itemId'] ?? '')
    if (index !== undefined) this.activate(index)
  }

  onClick = (event: MouseEvent) => {
    if (this.role !== 'listbox') return
    const found = this.itemOf(event.target)
    const id = found ? this.ids[found.index] : undefined
    if (!found || id === undefined) return
    this.activate(found.index)
    this.select(id, this.multiselect ? 'toggle' : 'only')
  }

  onFocusIn = (event: FocusEvent) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const id = target.closest<HTMLElement>('.lt-list-item')?.dataset['itemId']
    if (id !== undefined && id !== this._activeId) this._activeId = id
  }

  <template>
    {{! eslint-disable-next-line ember/template-no-invalid-interactive -- The handlers are of the items. Each item has a role and the focus. }}
    <div
      class='lt-list-root'
      {{this.setup}}
      {{on 'focusin' this.onFocusIn}}
      {{on 'focusout' this.onFocusOut}}
      {{on 'keydown' this.onKeyDown}}
      {{on 'click' this.onClick}}
    >
      <div
        class='lt-list'
        role={{this.role}}
        aria-label={{@label}}
        aria-multiselectable={{if this.multiselect 'true'}}
        aria-busy={{if this.busy 'true'}}
        data-lt-layout={{this.layout}}
        ...attributes
      >
        <div
          class='lt-list-scroller'
          {{VirtualScroll this.state}}
          {{this.startAtEnd}}
          {{this.sync this.items this.ids this.estimate this.heldIndex this.lanes}}
          {{this.observeWidth this.isCards}}
          {{this.attachHandle @handle}}
        >
          <div class='lt-list-sizer' style={{this.sizerStyle}}>
            {{#each this.views key='id' as |view|}}
              <div
                class='lt-list-item'
                role={{this.itemRole}}
                aria-posinset={{inc view.index}}
                aria-setsize={{this.ids.length}}
                aria-selected={{this.selectedFor view.id}}
                {{! eslint-disable-next-line ember/template-no-positive-tabindex -- It is 0 or -1. }}
                tabindex={{this.tabIndexFor view.id}}
                data-item-id={{view.id}}
                data-index={{view.index}}
                data-held={{if view.held ''}}
                data-lane={{view.lane}}
                style={{view.style}}
                {{this.measure view.id view.index}}
              >
                {{yield view.item view.index}}
              </div>
            {{/each}}
          </div>
        </div>
      </div>
      {{! The loading row is outside the role element: role=status is not an allowed child of a list. }}
      {{#if this.loadingStart}}
        <div class='lt-list-loading' role='status' data-edge='start'>{{this.l.t
            'list.loading'
          }}</div>
      {{/if}}
      {{#if this.loadingEnd}}
        <div class='lt-list-loading' role='status' data-edge='end'>{{this.l.t 'list.loading'}}</div>
      {{/if}}
    </div>
  </template>
}
