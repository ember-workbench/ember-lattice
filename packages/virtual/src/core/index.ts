// Ported from TanStack Virtual (MIT, Copyright (c) 2021-present Tanner Linsley), packages/virtual-core/src/index.ts @ 3.19.16.
import { createLazyMeasurementsView, getMeasurementKey } from './lazy-measurements.ts'
import { DEV, approxEqual, debounce, memo, notUndefined } from './utils.ts'
import { toVirtualOffset } from '../scaled-scroll.ts'
import type { ScaledScroll } from '../scaled-scroll.ts'
import {
  classifyScrollEvent,
  externalRetiresCommand,
  flingCaught,
  flingSpedUp,
} from './scroll-classifier.ts'
import { IosGesture, isIOSWebKit, isWebKit, momentumOverridesWrites } from './ios-gesture.ts'
import type { ScrollEventKind, ScrollPhase, ScrollSample } from './scroll-classifier.ts'

export { _resetIOSDetectionForTests } from './ios-gesture.ts'
export { approxEqual, debounce, memo, notUndefined } from './utils.ts'
export type { NoInfer, PartialKeys } from './utils.ts'

//

type ScrollDirection = 'forward' | 'backward'

export type ScrollAlignment = 'start' | 'center' | 'end' | 'auto'

type ScrollBehavior = 'auto' | 'smooth' | 'instant'

type ScrollAnchor = 'start' | 'end'

type FollowOnAppend = boolean | ScrollBehavior

export interface ScrollToOptions {
  align?: ScrollAlignment
  behavior?: ScrollBehavior
}

type ScrollToOffsetOptions = ScrollToOptions

type ScrollToIndexOptions = ScrollToOptions

type ScrollToEndOptions = Pick<ScrollToOptions, 'behavior'>

export interface Range {
  startIndex: number
  endIndex: number
  overscan: number
  count: number
  /**
   * Lane count of the virtualizer. When greater than 1, `overscan` counts
   * rows of `lanes` items rather than single items.
   */
  lanes?: number
}

type Key = number | string | bigint

export interface VirtualItem {
  key: Key
  index: number
  start: number
  end: number
  size: number
  lane: number
}

export interface Rect {
  width: number
  height: number
}

//

const getRect = (element: HTMLElement): Rect => {
  const { clientWidth, clientHeight } = element
  return { width: clientWidth, height: clientHeight }
}

// Animation frames for `useAnimationFrameWithResizeObserver`, requested from
// the scroll element's own window rather than the global one.
const createFrameQueue = (targetWindow: Window) => {
  const ids = new Set<number>()
  return {
    schedule: (fn: () => void) => {
      const id = targetWindow.requestAnimationFrame(() => {
        ids.delete(id)
        fn()
      })
      ids.add(id)
    },
    cancel: () => {
      ids.forEach(id => targetWindow.cancelAnimationFrame(id))
      ids.clear()
    },
  }
}

export const defaultKeyExtractor = (index: number) => index

export const defaultRangeExtractor = (range: Range) => {
  // With lanes, the visible range is already aligned to whole rows; overscan
  // by whole rows too, so every lane gets the same number of items rendered
  // (and measured). Overscanning single items leaves partial rows, letting one
  // lane collect more measured sizes than the others and drift (#1036).
  const overscan = range.overscan * Math.max(range.lanes ?? 1, 1)
  const start = Math.max(range.startIndex - overscan, 0)
  const end = Math.min(range.endIndex + overscan, range.count - 1)
  const len = end - start + 1

  const arr = new Array<number>(len)
  for (let i = 0; i < len; i++) {
    arr[i] = start + i
  }
  return arr
}

export const observeElementRect = <T extends Element, TItemElement extends Element>(
  instance: Virtualizer<T, TItemElement>,
  cb: (rect: Rect) => void,
) => {
  const element = instance.scrollElement
  if (!element) {
    return
  }
  const targetWindow = instance.targetWindow
  if (!targetWindow) {
    return
  }

  const handler = (rect: Rect) => {
    const { width, height } = rect
    cb({ width: Math.round(width), height: Math.round(height) })
  }

  handler(getRect(element as unknown as HTMLElement))

  if (!targetWindow.ResizeObserver) {
    return () => {}
  }

  const frames = createFrameQueue(targetWindow)
  const observer = new targetWindow.ResizeObserver(() => {
    const run = () => {
      handler(getRect(element as unknown as HTMLElement))
    }

    if (instance.options.useAnimationFrameWithResizeObserver) frames.schedule(run)
    else run()
  })

  observer.observe(element, { box: 'content-box' })

  return () => {
    observer.unobserve(element)
    frames.cancel()
  }
}

const addEventListenerOptions = {
  passive: true,
}

export const observeWindowRect = <TItemElement extends Element>(
  instance: Virtualizer<Window, TItemElement>,
  cb: (rect: Rect) => void,
) => {
  const element = instance.scrollElement
  if (!element) {
    return
  }

  const handler = () => {
    cb({ width: element.innerWidth, height: element.innerHeight })
  }
  handler()

  element.addEventListener('resize', handler, addEventListenerOptions)

  return () => {
    element.removeEventListener('resize', handler)
  }
}

const supportsScrollend = typeof window == 'undefined' ? true : 'onscrollend' in window

type ObserveOffsetCallBack = (offset: number, isScrolling: boolean) => void

// Shared core: both element and window variants attach scroll/scrollend
// listeners with the same lifecycle; they only differ in how to read the
// current offset from the scroll target.
const observeOffset = <T extends Element | Window, TItemElement extends Element>(
  instance: Virtualizer<T, TItemElement>,
  cb: ObserveOffsetCallBack,
  readOffset: (target: T) => number,
) => {
  const element = instance.scrollElement
  if (!element) {
    return
  }
  const targetWindow = instance.targetWindow
  if (!targetWindow) {
    return
  }

  const registerScrollendEvent = instance.options.useScrollendEvent && supportsScrollend

  let offset = 0
  const fallback = registerScrollendEvent
    ? null
    : debounce(
        targetWindow,
        () => cb(readOffset(element), false),
        instance.options.isScrollingResetDelay,
      )

  const createHandler = (isScrolling: boolean) => () => {
    offset = readOffset(element)
    fallback?.()
    cb(offset, isScrolling)
  }
  const handler = createHandler(true)
  const endHandler = createHandler(false)

  element.addEventListener('scroll', handler, addEventListenerOptions)
  if (registerScrollendEvent) {
    element.addEventListener('scrollend', endHandler, addEventListenerOptions)
  }
  return () => {
    element.removeEventListener('scroll', handler)
    if (registerScrollendEvent) {
      element.removeEventListener('scrollend', endHandler)
    }
    // Removing the listener doesn't retract a reset already queued by the
    // last scroll, and that call would land on a virtualizer that has been
    // torn down — in React, a dispatch into an unmounted tree.
    fallback?.cancel()
  }
}

// Lattice: a horizontal offset from the start of the content. In RTL, `scrollLeft` is negative.
const inlineOffset = (scrollLeft: number, isRtl: boolean) => scrollLeft * (isRtl ? -1 : 1)

export const observeElementOffset = <T extends Element, TItemElement extends Element>(
  instance: Virtualizer<T, TItemElement>,
  cb: ObserveOffsetCallBack,
) =>
  observeOffset(instance, cb, el => {
    const { horizontal, isRtl } = instance.options
    return horizontal ? inlineOffset(el.scrollLeft, isRtl) : el.scrollTop
  })

export const observeWindowOffset = <TItemElement extends Element>(
  instance: Virtualizer<Window, TItemElement>,
  cb: ObserveOffsetCallBack,
) => observeOffset(instance, cb, win => (instance.options.horizontal ? win.scrollX : win.scrollY))

// Lattice: the parts of `measureElement`. The size in the cache of an item, if it is measured.
const measuredSize = <TItemElement extends Element, T extends Element | Window>(
  instance: Virtualizer<T, TItemElement>,
  index: number,
) => instance.itemSizeCache.get(instance.options.getItemKey(index))

// The size that a ResizeObserver reports, if it has the border box.
const observedSize = (entry: ResizeObserverEntry | undefined, horizontal: boolean) => {
  const box = entry?.borderBoxSize?.[0]
  return box && Math.round(box[horizontal ? 'inlineSize' : 'blockSize'])
}

export const measureElement = <TItemElement extends Element, T extends Element | Window>(
  element: TItemElement,
  entry: ResizeObserverEntry | undefined,
  instance: Virtualizer<T, TItemElement>,
) => {
  // When useCachedMeasurements is enabled, return the cached size
  // (or estimateSize as fallback) instead of measuring the DOM.
  if (instance.options.useCachedMeasurements) {
    const index = instance.indexFromElement(element)
    return measuredSize(instance, index) ?? instance.options.estimateSize(index)
  }

  const observed = observedSize(entry, instance.options.horizontal)
  if (observed !== undefined) return observed

  // When called without a ResizeObserverEntry (sync measurement path),
  // return the previously measured size if available. This avoids a
  // synchronous layout read (offsetWidth/offsetHeight) on re-renders.
  // The ResizeObserver is already observing the element and will deliver
  // the accurate size asynchronously if it changed.
  // Users who need synchronous DOM reads can provide a custom measureElement.
  if (!entry) {
    const cachedSize = measuredSize(instance, instance.indexFromElement(element))
    if (cachedSize !== undefined) return cachedSize
  }

  return (element as unknown as HTMLElement)[
    instance.options.horizontal ? 'offsetWidth' : 'offsetHeight'
  ]
}

const scrollWithAdjustments = <
  TScrollElement extends Element | Window,
  TItemElement extends Element,
>(
  offset: number,
  { adjustments = 0, behavior }: { adjustments?: number; behavior?: ScrollBehavior },
  instance: Virtualizer<TScrollElement, TItemElement>,
) => {
  const { scrollElement, options } = instance
  const adjustedOffset = offset + adjustments
  const isRtlElement =
    options.horizontal &&
    options.isRtl &&
    scrollElement !== null &&
    'ownerDocument' in scrollElement

  scrollElement?.scrollTo?.({
    [options.horizontal ? 'left' : 'top']: isRtlElement ? -adjustedOffset : adjustedOffset,
    behavior,
  })
}

export const windowScroll: <T extends Window, TItemElement extends Element>(
  offset: number,
  options: { adjustments?: number; behavior?: ScrollBehavior },
  instance: Virtualizer<T, TItemElement>,
) => void = scrollWithAdjustments

export const elementScroll: <T extends Element, TItemElement extends Element>(
  offset: number,
  options: { adjustments?: number; behavior?: ScrollBehavior },
  instance: Virtualizer<T, TItemElement>,
) => void = scrollWithAdjustments

type LaneAssignmentMode = 'estimate' | 'measured'

export interface VirtualizerOptions<
  TScrollElement extends Element | Window,
  TItemElement extends Element,
> {
  // Required from the user
  count: number
  getScrollElement: () => TScrollElement | null
  estimateSize: (index: number) => number

  // Required from the framework adapter (but can be overridden)
  scrollToFn: (
    offset: number,
    options: { adjustments?: number; behavior?: ScrollBehavior },
    instance: Virtualizer<TScrollElement, TItemElement>,
  ) => void
  observeElementRect: (
    instance: Virtualizer<TScrollElement, TItemElement>,
    cb: (rect: Rect) => void,
  ) => void | (() => void)
  observeElementOffset: (
    instance: Virtualizer<TScrollElement, TItemElement>,
    cb: ObserveOffsetCallBack,
  ) => void | (() => void)
  // Optional
  debug?: boolean
  initialRect?: Rect
  onChange?: (instance: Virtualizer<TScrollElement, TItemElement>, sync: boolean) => void
  measureElement?: (
    element: TItemElement,
    entry: ResizeObserverEntry | undefined,
    instance: Virtualizer<TScrollElement, TItemElement>,
  ) => number
  overscan?: number
  horizontal?: boolean
  paddingStart?: number
  paddingEnd?: number
  scrollPaddingStart?: number
  scrollPaddingEnd?: number
  initialOffset?: number | ((instance: Virtualizer<TScrollElement, TItemElement>) => number)
  getItemKey?: (index: number) => Key
  rangeExtractor?: (range: Range) => Array<number>
  scrollMargin?: number
  gap?: number
  indexAttribute?: string
  initialMeasurementsCache?: Array<VirtualItem>
  lanes?: number
  anchorTo?: ScrollAnchor
  followOnAppend?: FollowOnAppend
  scrollEndThreshold?: number
  isScrollingResetDelay?: number
  useScrollendEvent?: boolean
  enabled?: boolean
  isRtl?: boolean
  useAnimationFrameWithResizeObserver?: boolean
  laneAssignmentMode?: LaneAssignmentMode
  useCachedMeasurements?: boolean
  // Lattice (ADR 0003): the element works in real offsets, the virtualizer in virtual offsets.
  scrollScale?: ScaledScroll
  // Lattice (ADR 0030): called when `isUserScrolling` changes. It does not call `onChange`, so
  // the renders stay as upstream has them. It can come in a render: write no tracked state in it.
  onUserScrollChange?: (
    instance: Virtualizer<TScrollElement, TItemElement>,
    isUserScrolling: boolean,
  ) => void
}

type ScrollState = {
  // what we want
  index: number | null
  align: ScrollAlignment
  // scrollToEnd: track the DOM max scroll offset instead of the item's offset
  toEnd?: boolean

  // lifecycle
  startedAt: number
  // how the command was asked to scroll; a queued command writes with it
  behavior: ScrollBehavior

  // target tracking
  lastTargetOffset: number

  // settling
  stableFrames: number
  phase: ScrollPhase

  // A `queued` command's view of the fling it waits for: the scroll events
  // since it was queued, at most the last 200ms (`flingSpedUp`,
  // `flingCaught`). Read only while `queued`.
  samples?: Array<ScrollSample>
}

const initialScrollPhase = (behavior: ScrollBehavior, atTarget: boolean): ScrollPhase =>
  behavior === 'smooth' ? (atTarget ? 'smoothLanded' : 'smooth') : 'instant'

// A smooth scroll owns the position: size compensation, the prepend anchor
// sync and far measurements hold off until it switches to instant writes.
const isSmoothScroll = (state: ScrollState | null): state is ScrollState =>
  state?.phase === 'smooth' || state?.phase === 'smoothLanded'

// What `setOptions` decided about the scroll position for `_willUpdate` to
// carry out once the consumer has rendered: keep the reading anchor in place
// after a prepend (`scrollOffset` already moved by `delta`, the element has
// not), or follow an append to the end. A prepend that qualifies for both
// only follows.
type PendingScrollAnchor =
  { kind: 'anchor'; delta: number } | { kind: 'follow'; behavior: ScrollBehavior }

function isAppendWithTrim(
  prevCount: number,
  nextCount: number,
  getPreviousKey: (index: number) => Key,
  getNextKey: (index: number) => Key,
): boolean {
  if (nextCount === 0) return false

  const removedKeys = trimmedKeys(prevCount, getPreviousKey, getNextKey(0))
  const removedCount = removedKeys.length
  const retainedCount = prevCount - removedCount
  if (retainedCount === 0 || retainedCount >= nextCount) return false

  for (let i = 0; i < retainedCount; i++) {
    if (getNextKey(i) !== getPreviousKey(removedCount + i)) return false
  }
  return !hasKeyOf(new Set(removedKeys), retainedCount, nextCount, getNextKey)
}

// Lattice: whether an item from `start` to `end` has one of the keys.
function hasKeyOf(
  keys: Set<Key>,
  start: number,
  end: number,
  getKey: (index: number) => Key,
): boolean {
  for (let i = start; i < end; i++) {
    if (keys.has(getKey(i))) return true
  }
  return false
}

// Lattice: whether a change of the items put new ones at the end.
function isAppend(
  prevCount: number,
  next: { count: number; getItemKey: (index: number) => Key },
  getPreviousKey: (index: number) => Key,
): boolean {
  const lastKeyStays =
    prevCount > 0 && next.getItemKey(next.count - 1) === getPreviousKey(prevCount - 1)
  if (lastKeyStays) return false
  return (
    next.count > prevCount ||
    isAppendWithTrim(prevCount, next.count, getPreviousKey, next.getItemKey)
  )
}

// Lattice: the keys of a list before `firstKey`: all of them when it is not in the list.
function trimmedKeys(count: number, getKey: (index: number) => Key, firstKey: Key): Key[] {
  const keys: Key[] = []
  for (let i = 0; i < count; i++) {
    const key = getKey(i)
    if (key === firstKey) break
    keys.push(key)
  }
  return keys
}

// Lattice: the lanes while `_measureLanes` places the items.
// ✅ Performance: Track last item index per lane for O(1) lookup.
// Running end position of each lane's last item, so the shortest lane
// can be found with an O(lanes) argmin instead of the old backward walk
// through `measurements` (getFurthestMeasurement). `filled` tracks
// how many lanes have at least one item, mirroring the previous
// "all lanes seen → shortest lane, else i % lanes" branch.
type LaneEnds = {
  lastIndex: Array<number | undefined>
  end: Float64Array
  filled: number
}

// The lanes of the items that a rebuild keeps.
function laneEndsOf(measurements: Array<VirtualItem>, lanes: number): LaneEnds {
  const ends: LaneEnds = {
    lastIndex: new Array<number | undefined>(lanes).fill(undefined),
    end: new Float64Array(lanes),
    filled: 0,
  }
  measurements.forEach((item, index) => extendLane(ends, item.lane, index, item.end))
  return ends
}

// ✅ Performance: Update lane's last item index + running end
function extendLane(ends: LaneEnds, lane: number, index: number, end: number) {
  if (ends.lastIndex[lane] === undefined) ends.filled++
  ends.lastIndex[lane] = index
  ends.end[lane] = end
}

// The lane of an item that has none. Not every lane seeded yet — seed lanes in order,
// matching the previous `i % lanes` fallback for the first row.
function nextLane(ends: LaneEnds, index: number): number {
  const lanes = ends.end.length
  return ends.filled < lanes ? index % lanes : shortestLane(ends)
}

// Every lane seeded: the shortest lane. Tie-break on the lane's last-item index to
// preserve the previous sort-by-(end, index) placement exactly.
function shortestLane({ lastIndex, end }: LaneEnds): number {
  let best = 0
  for (let lane = 1; lane < end.length; lane++) {
    const shorter =
      end[lane]! < end[best]! || (end[lane] === end[best] && lastIndex[lane]! < lastIndex[best]!)
    if (shorter) best = lane
  }
  return best
}

// Lattice: the options that the layout reads (`getMeasurementOptions`).
type MeasurementOptions = Pick<
  Required<VirtualizerOptions<Element, Element>>,
  | 'count'
  | 'paddingStart'
  | 'scrollMargin'
  | 'getItemKey'
  | 'enabled'
  | 'lanes'
  | 'laneAssignmentMode'
  | 'gap'
>

// Lattice: a row in the layout that is built, and a resize of it. `previousSize` is the measured
// size when there is one: the layout can be older.
type BuiltRow = Pick<VirtualItem, 'key' | 'start' | 'size'>
type RowResize = { index: number; row: BuiltRow; previousSize: number; size: number }

// Lattice: what new options change at the edges of an end-anchored list. `anchor`: the row at the
// top of the view and how far the view is into it. `follow`: how to scroll to an appended end.
type EdgeChange = {
  anchor: { key: Key; offset: number } | null
  follow: ScrollBehavior | null
}

// Lattice: hide the overflow of an element for `_stopMomentum`. Returns the function that puts
// it back, or null where hiding it would move the content.
function hideOverflow(scroller: HTMLElement, horizontal: boolean): (() => boolean) | null {
  const { style } = scroller
  const property = horizontal ? 'overflow-x' : 'overflow-y'
  const value = style.getPropertyValue(property)
  const priority = style.getPropertyPriority(property)
  const crossSize = () => (horizontal ? scroller.clientHeight : scroller.clientWidth)
  const crossSizeBefore = crossSize()
  style.setProperty(property, 'hidden', 'important')
  // A classic scrollbar takes layout space, so hiding it would reflow the
  // content for two frames (a touchscreen laptop). Put it back before
  // anything paints and leave the command to the tail, as without a style.
  if (crossSize() !== crossSizeBefore) {
    style.setProperty(property, value, priority)
    return null
  }
  return () => {
    // False when the app replaced the hidden value: the fling may not
    // have stopped.
    const hidden =
      style.getPropertyValue(property) === 'hidden' &&
      style.getPropertyPriority(property) === 'important'
    if (hidden) style.setProperty(property, value, priority)
    return hidden
  }
}

// Lattice: whether the count, the first key or the last key changed.
function edgeKeysDiffer(
  prevCount: number,
  next: { count: number; getItemKey: (index: number) => Key },
  getPreviousKey: (index: number) => Key,
): boolean {
  if (next.count !== prevCount) return true
  if (prevCount === 0) return false
  return (
    next.getItemKey(0) !== getPreviousKey(0) ||
    next.getItemKey(prevCount - 1) !== getPreviousKey(prevCount - 1)
  )
}

// Lattice: a function, so that each virtualizer has its own objects.
const defaultOptions = () => ({
  debug: false,
  initialOffset: 0,
  overscan: 1,
  paddingStart: 0,
  paddingEnd: 0,
  scrollPaddingStart: 0,
  scrollPaddingEnd: 0,
  horizontal: false,
  getItemKey: defaultKeyExtractor,
  rangeExtractor: defaultRangeExtractor,
  onChange: () => {},
  onUserScrollChange: () => {},
  measureElement,
  initialRect: { width: 0, height: 0 },
  scrollMargin: 0,
  gap: 0,
  indexAttribute: 'data-index',
  initialMeasurementsCache: [],
  lanes: 1,
  anchorTo: 'start',
  followOnAppend: false,
  scrollEndThreshold: 1,
  isScrollingResetDelay: 150,
  enabled: true,
  isRtl: false,
  useScrollendEvent: false,
  useAnimationFrameWithResizeObserver: false,
  laneAssignmentMode: 'estimate',
  useCachedMeasurements: false,
})

// Skip `{...defaults, ...opts}` because explicit `undefined` values in
// opts would override defaults with `undefined`.
function mergeOptions<TScrollElement extends Element | Window, TItemElement extends Element>(
  opts: VirtualizerOptions<TScrollElement, TItemElement>,
) {
  const merged = defaultOptions() as unknown as Required<
    VirtualizerOptions<TScrollElement, TItemElement>
  >
  for (const key in opts) {
    const v: unknown = opts[key as keyof typeof opts]
    if (v !== undefined) Reflect.set(merged, key, v)
  }
  return merged
}

export class Virtualizer<TScrollElement extends Element | Window, TItemElement extends Element> {
  private unsubs: Array<void | (() => void)> = []
  options!: Required<VirtualizerOptions<TScrollElement, TItemElement>>
  scrollElement: TScrollElement | null = null
  targetWindow: (Window & typeof globalThis) | null = null
  isScrolling = false
  // Lattice (ADR 0030): true from a scroll event of the user until the scroll ends. An external
  // scroll event is the user (a wheel, a touch, a key, the scroll bar, a fling or a script), or a
  // frame of our own smooth scroll. Our writes (a command, a size correction, a hold) read back.
  isUserScrolling = false
  private scrollState: ScrollState | null = null
  measurementsCache: Array<VirtualItem> = []
  // Keys belong to the layout build, even when VirtualItems are read later.
  // The flat [start, size, ...] buffer is reused across builds.
  private _singleLaneMeasurements: {
    flat: Float64Array
    items: Array<Key | VirtualItem>
  } | null = null
  itemSizeCache = new Map<Key, number>()
  private itemSizeCacheVersion = 0
  private builtMeasurementOptions: object | null = null
  private builtItemSizeCacheVersion = -1
  private pendingResizes: Array<{ index: number; delta: number }> = []
  private laneAssignments = new Map<number, number>() // index → lane cache
  // Earliest index dirtied since last getMeasurements() rebuild, or null.
  private pendingMin: number | null = null
  private prevLanes: number | undefined = undefined
  private lanesChangedFlag = false
  private lanesSettling = false
  // Whether `initialMeasurementsCache` has seeded `itemSizeCache`. It is
  // read once: a list that empties and refills keeps the sizes measured
  // since, rather than going back to the snapshot's. `enabled: false`
  // resets it along with the sizes.
  private initialMeasurementsCacheApplied = false
  private pendingScrollAnchor: PendingScrollAnchor | null = null
  scrollRect: Rect | null = null
  /**
   * The scroll position in the list's layout, consistent with
   * `getOffsetForIndex`, `scrollToOffset` and `initialOffset`. While a
   * correction is held (`_holdOffset`), `getVirtualItems()` and
   * `getTotalSize()` describe what is rendered, shifted by the held amount;
   * this stays the layout position.
   */
  scrollOffset: number | null = null
  scrollDirection: ScrollDirection | null = null
  /**
   * @deprecated Always 0: a scroll correction is folded into `scrollOffset`
   * at once, so there is never an outstanding adjustment to add to it. Read
   * `scrollOffset` alone.
   */
  get scrollAdjustments() {
    return 0
  }
  // Scroll corrections (a prepend's anchor delta, size changes above the
  // viewport) that could not be written to the element because a write was
  // impossible at the time (see `_canWriteScroll`): the difference between
  // `scrollOffset`, which always carries the corrected layout position, and
  // where the element is. While it is non-zero the rows and the total size
  // are exposed shifted by `-_holdOffset`, so every adapter renders the
  // reader's row where it was, writes subtract it (`_scrollToOffset`) and
  // scroll events add it back (the handler in `_willUpdate`). Released by
  // `_flushHoldIfReady`: the rows re-render in layout coordinates and the
  // element moves by the same amount in one paint.
  private _holdOffset = 0
  // Set in WebKit from a wheel event until 150ms pass without one, whether
  // or not that event scrolled this element. Corrections are held meanwhile
  // (see `_canWriteScroll`).
  private _wheelTimer: number | null = null
  // The frame a hold at the top is written in (`_flushHoldAtTop`).
  private _edgeFlushFrame: number | null = null
  // Whether the element's last scroll event reported a position past either
  // edge (the rubber-band bounce). Judged at report time against the
  // element's own max, with a 1px tolerance for a fractional scrollTop: a
  // sizer that shrinks after the report (a trim) is not a bounce, and
  // `scrollOffset` is no judge either, since an eager bump past the max while
  // the sizer has not grown yet (#1258) is not one.
  //
  // Stored rather than read from the element when a write is decided. The
  // two differ once a write has landed but not been reported back, and in
  // that window the element reads in bounds while `scrollOffset` is still
  // the pre-write value. With the anchor sync now skipped in that window
  // (`_awaitingCommandReadBack`), the remaining difference is the trim: a
  // list that shrank under the position reads past the element's max until
  // the browser clamps it, which is where the anchor's write has to go
  // (`followOnAppend does not follow 'trim only'`; reading the element at
  // write time still moves 49 of 1080 snapshot seeds).
  private _reportedOverscroll = false
  // How far the scroll element extends past the end of the list: other
  // content that shares it (#1371). Read with the element's scroll range on
  // scroll reports and on attach, against the sizer the element has (the
  // last `getTotalSize()` an adapter drew), not a layout that measurements
  // moved since.
  private _trailing = 0
  private _drawnListEnd = Infinity
  // The touch gesture in progress (see `IosGesture`). Its tail closing on
  // its own makes a write possible again: the last momentum frame may have
  // come before the timer. The hold is released first, so a command that
  // waited for the tail is written over rows already back in layout
  // coordinates.
  private _iosGesture = new IosGesture({
    getWindow: () => this.targetWindow,
    now: () => this.now(),
    // The end of a fling can move less than a pixel per scroll event, so
    // events can stop for 150ms while the fling is still running (seen on
    // an iPhone, 27.0.1). A command waiting for it would then be written
    // into the fling and overridden. The element having moved since the
    // last event means it has not ended: wait again. Not while our own
    // write has yet to report: that moved it.
    tailStillMoving: () => {
      const state = this.scrollState
      if (state?.phase !== 'queued' || this.pendingWrite !== null) {
        return false
      }
      const now = this._readElementOffset()
      if (
        now === null ||
        this._lastElementOffset === null ||
        Math.abs(now - this._lastElementOffset) < 1
      ) {
        return false
      }
      this._lastElementOffset = now
      // It moved with no event: a sample, so the speed `flingCaught` reads
      // when it stops is not the one from before the silence.
      state.samples = [...(state.samples ?? []), { t: this.now(), offset: now }]
      return true
    },
    onTailClosed: () => {
      // A fling that stopped at speed was caught by a finger that is still
      // down, with no touch events: the user has taken over, as with a
      // drag, and iOS would undo the write anyway.
      const state = this.scrollState
      if (state?.phase === 'queued' && flingCaught(state.samples ?? [])) {
        this.scrollState = null
      }
      this._flushHoldIfReady(true)
      this._writeAwaitingCommand()
      // A clamped write the touch held back; a command written above has
      // cleared it.
      this._retryClampedAdjustment()
    },
  })
  // The last position the scroll handler was given, in the element's own
  // coordinates. The tail compares it with the element (`tailStillMoving`
  // above).
  private _lastElementOffset: number | null = null
  // Our last write to the element, from `_scrollToOffset` until the next
  // scroll event reports it (the only place it is cleared). Until then
  // `scrollOffset` may still hold the old position.
  //
  // - `target`: where the write puts the element (offset + the adjustment
  //   passed to `scrollToFn`).
  //   Safari (and Chrome/Firefox under certain DPRs) round writes to whole
  //   pixels: wrote 12345.5, read back 12346. A read-back within 1.5px of
  //   `target` is taken as our own and adopts the exact value, so reconcile
  //   does not see a moved target and write again; a user scroll has moved
  //   further by the time it reports.
  // - `smooth`: the write animates, so until it lands the element is
  //   somewhere between the old offset and `target`.
  // - `lowMaxes`: for a command's instant write, each scroll max below
  //   `target` the element had since the write. A command's target is
  //   clamped to the max at the write, but the sizer can shrink under it
  //   before the report (rows measured smaller, a count change) and grow
  //   back, so the read-back is the max the browser clamped to then rather
  //   than the element's current one. Read wherever the sizer can have
  //   been committed (`_noteClampMax`).
  private pendingWrite: {
    target: number
    smooth: boolean
    lowMaxes?: Array<number>
  } | null = null
  // Where the last scroll event reported our own write, until a report
  // anywhere else. The browser reports the write again when the element
  // comes to rest (`restEcho`).
  private _ownWriteAt: number | null = null
  // A compensation write from `applyScrollAdjustment` whose target exceeded
  // the element's scroll max at the moment of the write. The browser clamps
  // such a write because the consumer's sizer has not grown yet: an
  // end-anchored item growing at the bottom only extends `scrollHeight` to
  // its own end, so with `paddingEnd > 0` the clamp lands exactly
  // `paddingEnd` short of the target (#1258). `_willUpdate` re-issues the
  // write once the sizer has caught up; the clamped read-back keeps it
  // pending, any other scroll event (a real gesture) cancels it.
  private _clampedAdjustment: { target: number; maxAtWrite: number } | null = null
  shouldAdjustScrollPositionOnItemSizeChange:
    | undefined
    | ((
        item: VirtualItem,
        delta: number,
        instance: Virtualizer<TScrollElement, TItemElement>,
      ) => boolean)
  elementsCache = new Map<Key, TItemElement>()
  // Set while a ResizeObserver callback measures its entries; `resizeItem`
  // records the pending notify here instead of firing it per entry.
  private _resizeBatch: { sync: boolean; notify?: boolean } | null = null
  // Set while a microtask waits to run `dropDisconnected` again.
  private _dropQueued = false
  private now = () => this.targetWindow?.performance?.now?.() ?? Date.now()
  private observer = (() => {
    let _ro: ResizeObserver | null = null
    let _frames: ReturnType<typeof createFrameQueue> | null = null
    let delivering = false
    let observeQueued = false
    const pendingObservations = new Set<Element>()

    const get = () => {
      if (_ro) {
        return _ro
      }

      const targetWindow = this.targetWindow
      if (!targetWindow || !targetWindow.ResizeObserver) {
        return null
      }

      const frames = (_frames = createFrameQueue(targetWindow))
      return (_ro = new targetWindow.ResizeObserver(entries => {
        const run = () => {
          // Measure every entry before notifying. A notify that adjusted
          // scroll re-renders synchronously, and that render can unmount
          // nodes whose entries are still queued here, leaving them
          // unmeasured. With lanes, a half-measured row lets one lane drift
          // away from the others (#1036).
          const batch: { sync: boolean; notify?: boolean } = { sync: false }
          this._resizeBatch = batch
          try {
            entries.forEach(measureEntry)
          } finally {
            this._resizeBatch = null
            if (batch.notify) {
              this._notifyResize(batch.sync)
              // Ref-null callbacks run before the host nodes are detached.
              // Drop them after the sync renders, before the browser gathers
              // another round of ResizeObserver entries at their new depth.
              this.measureElement(null)
            }
          }
        }
        if (this.options.useAnimationFrameWithResizeObserver) {
          frames.schedule(run)
        } else {
          delivering = true
          try {
            run()
          } finally {
            delivering = false
          }
        }
      }))
    }

    const measureEntry = (entry: ResizeObserverEntry) => {
      const node = entry.target as TItemElement
      const index = this.indexFromElement(node)

      if (!node.isConnected) {
        this.observer.unobserve(node)
        // Find the cache entry pointing to this exact node and remove
        // it. We can't call getItemKey(index) here because items may
        // have been removed since this node was rendered — the index
        // could be stale and out-of-bounds in the user's data array
        // (regression test in e2e/.../stale-index.spec.ts, fix #1148).
        // The === comparison naturally handles the React-replaced-
        // a-node-for-the-same-key case: that entry now points to a
        // different node, so this loop won't match.
        for (const [cacheKey, cachedNode] of this.elementsCache) {
          if (cachedNode === node) {
            this.elementsCache.delete(cacheKey)
            break
          }
        }
        return
      }

      if (!this.isIndexInRange(index)) return

      if (this.shouldMeasureDuringScroll(index)) {
        this.resizeItem(index, this.options.measureElement(node, entry, this))
      }
    }

    return {
      disconnect: () => {
        get()?.disconnect()
        _frames?.cancel()
        pendingObservations.clear()
        observeQueued = false
        _ro = null
        _frames = null
      },
      observe: (target: Element) => {
        const observer = get()
        if (!observer) return
        if (!delivering) {
          observer.observe(target, { box: 'border-box' })
          return
        }
        // A sync render can also mount rows at the depth being delivered.
        // A microtask is still inside that delivery: register next frame,
        // while measureElement continues to measure the new row immediately.
        pendingObservations.add(target)
        if (!observeQueued) {
          observeQueued = true
          _frames?.schedule(() => {
            observeQueued = false
            pendingObservations.forEach(node => {
              if (node.isConnected) _ro?.observe(node, { box: 'border-box' })
            })
            pendingObservations.clear()
          })
        }
      },
      unobserve: (target: Element) => {
        pendingObservations.delete(target)
        get()?.unobserve(target)
      },
    }
  })()
  range: { startIndex: number; endIndex: number } | null = null

  constructor(opts: VirtualizerOptions<TScrollElement, TItemElement>) {
    this.setOptions(opts)
  }

  setOptions = (opts: VirtualizerOptions<TScrollElement, TItemElement>) => {
    const merged = mergeOptions(opts)
    const change = this._edgeChange(merged)
    this.options = merged
    if (change === null) return

    // When edge keys changed (prepend, trim, reorder, etc.) the key→index
    // mapping has shifted. Force a full measurement rebuild so the anchor
    // resolution below reads positions from the new layout, not the stale
    // memoised cache. Without this, a stable `getItemKey` reference +
    // unchanged `count` would let getMeasurements() return the old layout.
    this.pendingMin = 0
    this.itemSizeCacheVersion++

    const anchorDelta = this._moveToAnchor(change)
    if (change.follow) {
      this.pendingScrollAnchor = { kind: 'follow', behavior: change.follow }
    } else if (anchorDelta !== null) {
      this._queueAnchor(anchorDelta)
    }
  }

  // Lattice: the parts of `setOptions`. How new options change the edges of an end-anchored
  // list, read from the layout of the options before them. Null when the edges stay.
  private _edgeChange(
    next: Required<VirtualizerOptions<TScrollElement, TItemElement>>,
  ): EdgeChange | null {
    const prev = this.options as
      Required<VirtualizerOptions<TScrollElement, TItemElement>> | undefined
    if (!prev?.enabled || !this._holdsEnd(next)) return null

    const measurements = this.getMeasurements()
    const previousItems = this._singleLaneMeasurements?.items ?? measurements
    const getPreviousKey = (index: number) => getMeasurementKey(previousItems[index]!)
    if (!edgeKeysDiffer(prev.count, next, getPreviousKey)) return null

    return {
      anchor: prev.count > 0 ? this._readingAnchor(measurements) : null,
      follow: this._followBehavior(prev, next, getPreviousKey),
    }
  }

  private _holdsEnd({ enabled, anchorTo }: { enabled: boolean; anchorTo: 'start' | 'end' }) {
    return enabled && anchorTo === 'end' && this.scrollElement !== null
  }

  // The row at the top of the view, and how far the view is into it.
  private _readingAnchor(measurements: Array<VirtualItem>): EdgeChange['anchor'] {
    const item = this.getVirtualItemForOffset(this.getScrollOffset()) ?? measurements[0]
    return item ? { key: item.key, offset: this.getScrollOffset() - item.start } : null
  }

  // How to follow an append to the end, or null: the option is off, the reader is not at the
  // end, or the change is not an append.
  private _followBehavior(
    prev: { count: number; scrollEndThreshold: number },
    next: { count: number; followOnAppend: FollowOnAppend; getItemKey: (index: number) => Key },
    getPreviousKey: (index: number) => Key,
  ): ScrollBehavior | null {
    const behavior = next.followOnAppend === true ? 'auto' : next.followOnAppend || null
    if (!behavior || next.count === 0 || !this.isAtEnd(prev.scrollEndThreshold)) return null
    return isAppend(prev.count, next, getPreviousKey) ? behavior : null
  }

  // Eagerly adjust scrollOffset so the virtualizer computes the correct
  // visible range during the current render pass — before _willUpdate
  // syncs the DOM scroll position in a layout effect. Without this,
  // the virtualizer would render the wrong items for one frame (the
  // estimate-based positions are stale) and then correct in the next
  // frame, producing a visible "jump" on prepend with dynamic sizes.
  // Not before a scroll command's write has been read back: `scrollOffset`
  // is still the pre-command position, so the anchor would be resolved
  // against rows that are no longer where the command put the element, and
  // the sync would write that stale offset over the command. Reconcile
  // retargets an index or end command from the new layout; an offset
  // command lands where it was written (#1307, step 5).
  // Returns how far it moved `scrollOffset`, or null.
  private _moveToAnchor({ anchor, follow }: EdgeChange): number | null {
    if (!anchor || this.scrollOffset === null || this._awaitingCommandReadBack()) return null
    const anchorItem = this._itemWithKey(anchor.key)
    if (!anchorItem) return null
    // Clamp to the reachable range's lower bound — the anchor's offset may
    // have been derived from a transiently negative scrollOffset
    // (rubber-band), and a negative tracked offset never self-heals
    // when the element cannot scroll (#1229).
    const newOffset = Math.max(0, anchorItem.start + anchor.offset)
    // A no-op end scroll emits no event to correct a reading-anchor offset.
    if (follow || newOffset === this.scrollOffset) return null
    const delta = newOffset - this.scrollOffset
    this.scrollOffset = newOffset
    return delta
  }

  private _itemWithKey(key: Key): VirtualItem | undefined {
    const measurements = this.getMeasurements()
    const { count, getItemKey } = this.options
    let idx = 0
    while (idx < count && getItemKey(idx) !== key) {
      idx++
    }
    return idx < count ? measurements[idx] : undefined
  }

  private _queueAnchor(delta: number) {
    if (this._canWriteScroll()) {
      this.pendingScrollAnchor = { kind: 'anchor', delta }
      return
    }
    // The element cannot take the write (a touch owns it on iOS, it is
    // overscrolled, or wheel input runs in WebKit). Hold the delta
    // instead: this render already exposes the rows and the total
    // shifted back by it, so the reader's row stays put, and the flush
    // writes it once a write is possible.
    this._holdOffset += delta
    this._followAnchor(delta)
  }
  private notify = (sync: boolean) => {
    this.options.onChange?.(this, sync)
  }

  // Notify after a resize, or once after a batch of them.
  private _notifyResize(sync: boolean) {
    this.notify(sync)
    this._noteClampMax()
    // A consumer that grows the sizer synchronously inside `onChange`
    // (direct DOM updates) may never re-render when the range is
    // unchanged, so retry a clamped write here rather than only in
    // `_willUpdate` (#1266).
    this._flushHoldIfReady(true)
    this._retryClampedAdjustment()
  }

  // Returns `true` when it performed a synchronous `scrollTop` write this
  // tick, `false` when the delta was zero or the write was deferred (iOS).
  // `resizeItem` uses that to decide whether the follow-up `notify` must be
  // synchronous so the grown transforms commit in the same paint (#1227).
  private applyScrollAdjustment(delta: number, behavior?: ScrollBehavior): boolean {
    if (delta === 0) return false

    if (DEV && this.options.debug) {
      console.info('correction', delta)
    }

    // The correction moves the content the viewport is on; an offset target
    // moves with it, or reconcile would wait for a position it can never see.
    this._followOffsetTarget(delta)

    if (!this._canWriteScroll()) {
      // Hold the correction: `scrollOffset` takes it as if written, the rows
      // are exposed shifted back by it. The notify must be synchronous like
      // a write's, so the shifted rows commit in the same paint as the
      // content change that caused the correction.
      this._holdOffset += delta
      if (this.scrollOffset !== null) this.scrollOffset += delta
      return true
    }
    this._writeAdjustment(delta, behavior)
    return true
  }

  // Lattice: the write of `applyScrollAdjustment`.
  private _writeAdjustment(delta: number, behavior?: ScrollBehavior) {
    const offset = this.getScrollOffset()
    this._clampedAdjustment = this._clampedBy(offset + delta)
    const write = this._scrollToOffset(offset, {
      adjustments: delta,
      behavior,
    })
    // Eagerly carry the intended target in `scrollOffset` so callers that
    // read it before the next scroll event — notably the next `resizeItem`
    // tick's `getVirtualDistanceFromEnd()` / `wasAtEnd` check — see the
    // post-adjustment position even when the DOM `scrollTop` write was
    // clamped because the consumer hasn't grown the sizer yet (`notify()`
    // runs after this in `resizeItem`). Same idea as the eager
    // `scrollOffset` adjustment for prepend in `setOptions` (#1176). A
    // `scrollToFn` that reports the write synchronously has already set
    // `scrollOffset` to the read-back (and cleared `pendingWrite`).
    if (this.scrollOffset === null) return
    if (this.pendingWrite === write) this.scrollOffset += delta
    // Clamp only the lower bound: a negative offset is unreachable, and
    // on an unscrollable element (content fits the viewport) no scroll
    // event ever fires to correct it, permanently skewing
    // getDistanceFromEnd() and wedging the hold flush (#1229).
    // Upper-bound overflow stays untouched — it is transiently
    // legitimate mid-prepend while the consumer's sizer catches up.
    if (this.scrollOffset < 0) this.scrollOffset = 0
  }

  private maybeNotify = memo(
    () => {
      this.calculateRange()

      return [
        this.isScrolling,
        this.range ? this.range.startIndex : null,
        this.range ? this.range.endIndex : null,
      ]
    },
    isScrolling => {
      this.notify(isScrolling)
    },
    {
      key: DEV && 'maybeNotify',
      debug: () => this.options.debug,
      initialDeps: [
        this.isScrolling,
        this.range ? this.range.startIndex : null,
        this.range ? this.range.endIndex : null,
      ] as [boolean, number | null, number | null],
    },
  )

  private cleanup = () => {
    this.unsubs.filter(Boolean).forEach(d => d!())
    this.unsubs = []
    this.observer.disconnect()
    if (this.rafId != null && this.targetWindow) {
      this.targetWindow.cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.scrollState = null
    // The element is let go of: give it back its overflow now. A stop the
    // next element needs starts afresh.
    this._momentumStop?.restore()
    this._momentumStop = null
    // The debounce cancelled above is the only thing that writes `isScrolling`
    // back to false, so a cleanup inside the reset window would strand it, and
    // the direction derived from it, as true. That matters because `cleanup`
    // also runs when the scroll element changes or `enabled` goes false, where
    // the instance lives on.
    this.isScrolling = false
    this._setUserScrolling(false)
    this.scrollDirection = null
    // The iOS gesture/deferral state is scoped to the current scroll
    // element: the touch listeners that maintain it were just removed, and
    // an in-flight touch keeps targeting the old element (implicit touch
    // capture), so the new element never reports it. Carrying the state
    // over would replay a stale deferred delta on the new element's first
    // flush, and a cleanup that lands mid-touch or inside the post-touchend
    // grace window would strand the gesture (the listeners that end it were
    // just removed), deferring every adjustment on the new element until
    // its next touch cycle.
    this._holdOffset = 0
    this._clearWheelTimer()
    if (this._edgeFlushFrame !== null) {
      this.targetWindow?.cancelAnimationFrame(this._edgeFlushFrame)
    }
    this._edgeFlushFrame = null
    this._reportedOverscroll = false
    this._trailing = 0
    // (The gesture was ended with its listeners, in the unsubs above.)
    this._clampedAdjustment = null
    // A write to the old element will never be read back.
    this.pendingWrite = null
    this._ownWriteAt = null
    this.scrollElement = null
    this.targetWindow = null
  }

  _didMount = () => {
    return () => {
      this.cleanup()
    }
  }

  _willUpdate = () => {
    const scrollElement = this.options.enabled ? this.options.getScrollElement() : null

    if (this.scrollElement !== scrollElement) {
      this.cleanup()

      if (!scrollElement) {
        this.maybeNotify()
        return
      }
      this._attach(scrollElement)
    }

    // The consumer has committed the sizer.
    this._noteClampMax()

    const anchor = this.pendingScrollAnchor
    this.pendingScrollAnchor = null

    if (anchor && this.scrollElement && this.options.enabled) this._applyAnchor(anchor)

    // A hold whose cause has passed without a scroll event (the sizer caught
    // up with a position that read as overscrolled) is written here. An
    // update scheduled from a layout effect commits before paint, so the
    // notify need not be synchronous.
    this._flushHoldIfReady(false)
    // The consumer has committed the new total size by now, so a clamped
    // compensation write may have room (#1258).
    this._retryClampedAdjustment()
  }

  // Lattice: the parts of `_willUpdate`. Carry out what `setOptions` decided.
  private _applyAnchor(anchor: PendingScrollAnchor) {
    if (anchor.kind === 'follow') {
      this.scrollToEnd({ behavior: anchor.behavior })
      return
    }
    // scrollOffset was eagerly adjusted in setOptions so the
    // virtualizer already computed the correct range during render.
    // Now sync the browser's actual scroll position to match.
    //
    // `setOptions` found the element writable; a scroll event between
    // it and this commit (a concurrent render) can have changed that.
    // Hold the delta after all and have the rows re-rendered shifted;
    // an update scheduled from a layout effect commits before paint.
    if (!this._canWriteScroll()) {
      this._holdOffset += anchor.delta
      this._followAnchor(anchor.delta)
      this.notify(false)
    } else if (
      isSmoothScroll(this.scrollState) &&
      !this._landedBeforeAnchor(this.scrollState, anchor.delta)
    ) {
      // A smooth programmatic scroll is still travelling. Writing scrollTop
      // here would cancel the browser's animation, and Chromium drops a
      // smooth request re-issued in the frame right after that cancel, so
      // the journey would be stranded. The target is index-based and
      // recomputes against the new layout in reconcileScroll, so let the
      // animation run; the next scroll event re-syncs the tracked offset.
      // A smooth scroll that has already landed (reconcile not yet
      // retired it) still gets the anchor sync.
    } else {
      this._followAnchor(anchor.delta)
      this._scrollToOffset(this.getScrollOffset())
    }
  }

  // Attach to a scroll element: watch its size and its offset, and give it the offset held.
  private _attach(scrollElement: TScrollElement) {
    this.scrollElement = scrollElement

    this.targetWindow =
      'ownerDocument' in scrollElement
        ? scrollElement.ownerDocument.defaultView
        : (scrollElement.window ?? null)

    this.elementsCache.forEach(cached => {
      this.observer.observe(cached)
    })

    let observing = false
    this.unsubs.push(
      this.options.observeElementRect(this, rect => {
        this.scrollRect = rect
        this.maybeNotify()
        // A render inside a delivery can detach rows without a ref-null
        // callback (Solid never makes one). Drop them as the row observer
        // does. The first call is the initial read, not a delivery, and
        // rows that are not attached yet stay observed through it.
        if (observing) this.measureElement(null)
      }),
    )
    observing = true

    this.unsubs.push(
      this.options.observeElementOffset(this, (offset, isScrolling) =>
        this._onScroll(offset, isScrolling),
      ),
    )

    this._listenForInput(this.scrollElement)

    this._scrollToOffset(this.getScrollOffset())
    // The rect observer has notified already; reading what follows the
    // list can change the range again.
    this._readTrailing(this._elementMaxScrollOffset())
    this.maybeNotify()
  }

  private _listenForInput(scrollElement: TScrollElement) {
    // Touch event listeners (iOS-aware deferral).
    if (!('addEventListener' in scrollElement)) return
    const target = scrollElement as unknown as EventTarget
    this.unsubs.push(this._iosGesture.listen(target))
    if (!isWebKit()) return
    const onWheel = () => this._onWheel()
    target.addEventListener('wheel', onWheel, addEventListenerOptions)
    this.unsubs.push(() => target.removeEventListener('wheel', onWheel))
  }

  private _onWheel() {
    const win = this.targetWindow
    if (win === null) return
    this._clearWheelTimer()
    this._wheelTimer = win.setTimeout(() => {
      this._wheelTimer = null
      this._flushHoldIfReady(true)
      this._retryClampedAdjustment()
    }, 150)
    // At the top the element stops moving, so no scroll event comes.
    this._flushHoldAtTop()
  }

  private _clearWheelTimer() {
    if (this._wheelTimer !== null) this.targetWindow?.clearTimeout(this._wheelTimer)
    this._wheelTimer = null
  }

  // Lattice: the scroll handler. Its steps are the methods after it.
  private _onScroll(reported: number, isScrolling: boolean) {
    const elementOffset = this._scrollScale()?.onScroll(reported) ?? reported
    const wasOverscrolled = this._reportedOverscroll
    const elementMax = this._readScrollRange(elementOffset, isScrolling)
    // Everything below works in layout coordinates.
    const layoutOffset = this._toLayoutOffset(elementOffset)

    const kind = this._classifyScrollEvent(layoutOffset, isScrolling, elementMax)
    if (kind === 'spurious') return

    // Read before an external event retires the command below: a frame of our smooth scroll is
    // not the user's.
    this._readUserScroll(kind, isScrolling)

    const offset = this._readCommand(kind, layoutOffset)
    this.pendingWrite = null
    this._readOwnWrite(kind, offset)

    const prevOffset = this.getScrollOffset()
    const prevDirection = this.scrollDirection
    this._adoptOffset(offset, isScrolling)

    if (kind === 'external' && isScrolling) {
      this._watchFling(elementOffset, {
        bounced: wasOverscrolled || this._reportedOverscroll,
        turned: this._turnedFrom(prevDirection),
      })
    }
    this._readGesture(kind, isScrolling, offset !== prevOffset)

    // A held correction is written once a write is possible.
    this._flushHoldIfReady(true)
    this._flushHoldAtTop()

    if (this.scrollState) this.scheduleScrollReconcile()
    this.maybeNotify()
  }

  private _adoptOffset(offset: number, isScrolling: boolean) {
    this.scrollDirection = isScrolling ? this._directionTo(offset, this.getScrollOffset()) : null
    this.scrollOffset = offset
    this.isScrolling = isScrolling
  }

  private _turnedFrom(direction: ScrollDirection | null): boolean {
    return direction !== null && this.scrollDirection !== direction
  }

  // Give the event to the touch gesture. A drag cancels a command that waits.
  private _readGesture(kind: ScrollEventKind, isScrolling: boolean, moved: boolean) {
    const dragged = this._iosGesture.onScroll({
      isScrolling,
      ownReadBack: kind === 'readBack',
      moved,
      // Neither our write's read-back nor a frame of our smooth
      // animation: the user or a fling moved it.
      external: this._isUserEvent(kind),
    })
    // The user scrolls: a command still waiting for the tail is
    // theirs to override, like a written one would be.
    if (dragged && this.scrollState?.phase === 'queued') this.scrollState = null
  }

  // Read the element's scroll range, and whether it reports a position past an edge.
  private _readScrollRange(elementOffset: number, isScrolling: boolean): number | null {
    // Past the top is never a resting position. Past the bottom is
    // judged only while scrolling: at rest the element has clamped,
    // and a stale sizer makes no bounce.
    const elementMax = isScrolling ? this._elementMaxScrollOffset() : null
    this._readTrailing(elementMax)
    this._reportedOverscroll =
      elementOffset < 0 || (elementMax !== null && elementOffset > elementMax + 1)
    this._lastElementOffset = elementOffset
    return elementMax
  }

  // An external event that is not a frame of our smooth scroll.
  private _isUserEvent(kind: ScrollEventKind) {
    const phase = this.scrollState?.phase
    return kind === 'external' && phase !== 'smooth' && phase !== 'smoothFinishing'
  }

  // Lattice (ADR 0030): the scroll of the user.
  private _readUserScroll(kind: ScrollEventKind, isScrolling: boolean) {
    if (!isScrolling) this._setUserScrolling(false)
    else if (this._isUserEvent(kind)) this._setUserScrolling(true)
  }

  // Read the event against the command in progress. Returns the offset to adopt.
  private _readCommand(kind: ScrollEventKind, offset: number): number {
    if (kind === 'readBack') {
      // Adopt the exact target over the browser's rounded value (see
      // `pendingWrite`).
      return this.pendingWrite!.target
    }
    const command = this.scrollState
    if (
      kind === 'clampedReadBack' &&
      command?.index != null &&
      // Not `elementMax`: an adapter can report the read-back at rest.
      offset < this.getMaxScrollOffset() - 1.5
    ) {
      // Our write, clamped at a max the sizer has since grown back
      // from: reconcile writes the target again, even when the layout
      // came back to the same end.
      command.lastTargetOffset = offset
      return offset
    }
    const target = () => this.getScrollStateTarget(command!)
    if (externalRetiresCommand({ kind, offset, command, target })) this.scrollState = null
    return offset
  }

  private _readOwnWrite(kind: ScrollEventKind, offset: number) {
    // Remember where our own write was reported. Its echo at rest
    // leaves that as it is; any other report clears it.
    if (kind === 'readBack' || kind === 'clampedReadBack' || kind === 'clampedEcho') {
      this._ownWriteAt = offset
    } else if (kind !== 'restEcho') {
      this._ownWriteAt = null
    }

    // A pending clamped compensation write (#1258) survives only its
    // own read-back, which the browser reports at the scroll max we
    // saw at write time. Anything else is a real gesture (or the write
    // landing after all), so drop it rather than yank the user later.
    // Not `kind !== 'clampedEcho'`: the classifier ranks `readBack` and
    // `clampedReadBack` first, and either can also sit at that max, so
    // the record must survive them too.
    if (
      this._clampedAdjustment !== null &&
      Math.abs(offset - this._clampedAdjustment.maxAtWrite) >= 1.5
    ) {
      this._clampedAdjustment = null
    }
  }

  // If the offset hasn't moved, this is the echo of our own
  // adjustment write — `applyScrollAdjustment` already folded it
  // into `scrollOffset`. There's no direction to infer, so leave
  // it alone; a real gesture always moves the offset.
  private _directionTo(offset: number, from: number): ScrollDirection | null {
    if (from === offset) return this.scrollDirection
    return from < offset ? 'forward' : 'backward'
  }

  // A finger that lands on a fling fires no touch events (#1307), so
  // while a command waits for the fling, the scroll events are all
  // that show the user taking over: the scroll turns back, or speeds
  // up (`flingSpedUp`). Momentum does neither inside the scroll
  // range; a bounce does both, so no part of one counts.
  private _watchFling(
    elementOffset: number,
    { bounced, turned }: { bounced: boolean; turned: boolean },
  ) {
    const queued = this.scrollState
    if (queued?.phase !== 'queued') return
    if (bounced) {
      queued.samples = []
      return
    }
    const t = this.now()
    queued.samples = [
      ...(queued.samples ?? []).filter(sample => t - sample.t <= 200),
      { t, offset: elementOffset },
    ]
    if (turned || flingSpedUp(queued.samples)) this.scrollState = null
  }

  // Classify a scroll event (see `ScrollEventKind`) from the state as it was
  // before the event. `offset` is the reported position in layout
  // coordinates; `elementMax` is the element's own max, read only while
  // scrolling (null otherwise).
  private _classifyScrollEvent = (
    offset: number,
    isScrolling: boolean,
    elementMax: number | null,
  ) =>
    classifyScrollEvent({
      offset,
      isScrolling,
      elementMax,
      holdOffset: this._holdOffset,
      scrollOffset: this.scrollOffset,
      pendingWrite: this.pendingWrite,
      clampedMaxAtWrite: this._clampedAdjustment?.maxAtWrite ?? null,
      ownWriteAt: this._ownWriteAt,
    })

  // Re-issue a compensation write the browser clamped because the sizer had
  // not grown yet (#1258, #1266). Called after `notify` in `resizeItem`,
  // which covers consumers that size the container synchronously inside
  // `onChange` (direct DOM updates, flushSync renders — where no re-render
  // may follow at all), and from `_willUpdate` for consumers that size it
  // during an asynchronous render. Both the clamped read-back and the
  // absence of one leave `_clampedAdjustment` set, so timing does not matter.
  // While the element cannot take a write (`_canWriteScroll`) the record is
  // kept for the next opportunity, the latest being the tail closing.
  private _retryClampedAdjustment = () => {
    if (
      this._clampedAdjustment === null ||
      !this.scrollElement ||
      !this.options.enabled ||
      !this._canWriteScroll()
    ) {
      return
    }
    const { target, maxAtWrite } = this._clampedAdjustment
    const max = this.getMaxScrollOffset()
    if (max > maxAtWrite + 0.5) {
      // Still short (the sizer grew only partially): stay pending against
      // the new max so the next opportunity retries.
      this._clampedAdjustment = target > max + 0.5 ? { target, maxAtWrite: max } : null
      this._scrollToOffset(target)
    }
  }

  // Write the command that `_startScroll` left waiting for the momentum
  // tail, against the layout as it is now (rows measured during the fling
  // have moved an index target).
  private _writeAwaitingCommand = () => {
    const state = this.scrollState
    if (state === null || state.phase !== 'queued') return
    const { behavior } = state
    this.getMeasurements()
    const offset = this.getScrollStateTarget(state)
    state.lastTargetOffset = offset
    // The hold flushed just before can leave a clamp retry (#1258); it
    // would write its old target over this command.
    this._clampedAdjustment = null
    state.phase = initialScrollPhase(
      behavior,
      state.index != null && approxEqual(offset, this.getScrollOffset()),
    )
    this._scrollToOffset(offset, { behavior })
    this.scheduleScrollReconcile()
  }

  // The element's position as the offset observers report it, or null for a
  // scroll element that is neither an element nor a window.
  private _readElementOffset = (): number | null => {
    const offset = this._readRawElementOffset()
    if (offset === null) return null
    return this._scrollScale()?.toVirtual(offset) ?? offset
  }

  // Lattice (ADR 0003): the scaled scroll layer, with the sizes of this layout.
  private _scrollScale = (): ScaledScroll | undefined => {
    const scale = this.options.scrollScale
    if (scale) {
      scale.size = { ...scale.size, totalSize: this.getTotalSize(), viewportSize: this.getSize() }
    }
    return scale
  }

  private _readRawElementOffset = (): number | null => {
    const el = this.scrollElement as unknown as Partial<
      Element & Pick<Window, 'scrollX' | 'scrollY'>
    > | null
    if (el == null) return null
    const { horizontal, isRtl } = this.options
    if (typeof el.scrollTop === 'number') {
      return horizontal ? inlineOffset(el.scrollLeft!, isRtl) : el.scrollTop
    }
    if (typeof el.scrollY === 'number') {
      return horizontal ? el.scrollX! : el.scrollY
    }
    return null
  }

  // Whether a scrollTop write made now would reach the element and stay:
  // - not on iOS while a touch gesture owns the scroll (`IosGesture`): a
  //   dragging finger ignores the write, momentum is cancelled by it on
  //   iOS 26 and earlier and overrides it within a frame on 27 (#884,
  //   #1307), so a correction is held through the tail on every version;
  // - not while the element is overscrolled past either edge (the
  //   rubber-band bounce): WebKit discards the write and the bounce can
  //   stall where it was (#1287);
  // - not in WebKit within 150ms of a wheel event: the write lands, but
  //   WebKit then discards the distance of the next wheel event, and a list
  //   of rows measured on the way up writes on most frames. In Playwright
  //   WebKit 26.0 a wheel event per frame lost about a third of its
  //   distance that way (#1398, #1400); a prepend's anchor write could be
  //   undone whole. With the hold, Safari 26.5.2 itself lost nothing on
  //   trackpad momentum and about 2.5% on a continuous mouse wheel, at the
  //   writes at the top (#1400); without it only Playwright is measured.
  // A write that is unwanted for another reason (a travelling smooth scroll
  // owns the position) is a separate check at the call sites.
  private _canWriteScroll = () =>
    !(isIOSWebKit() && this._iosGesture.inMotion()) &&
    !this._reportedOverscroll &&
    this._wheelTimer === null

  // A hold shifts the rows and leaves the element where it is, so the
  // element reaches its top while the layout has `_holdOffset` further to
  // go (or, for a negative hold, the layout reaches the top first). Wheel
  // input that never pauses would park the reader there, so there the wheel
  // hold ends early and the hold is written, two frames later (a prepend's
  // anchor written at once can be undone, #1398). The next wheel event
  // starts the wheel hold again. Not before the top: while the element
  // still moves, WebKit applies the write about two frames after the rows
  // have gone back to layout coordinates, and they show `_holdOffset` away
  // for those frames (measured with a 1200px and a one-viewport margin in
  // Playwright WebKit 26.0; not seen in 27.2, #1400). The list's top is
  // `scrollMargin` down the element, where held rows would be drawn over
  // what is above the list; the element still moves there, so those frames
  // are the lesser evil. Past the top (a bounce) the write waits: the next
  // wheel or scroll event tries again.
  // The end needs none of this: the total size is exposed short by the
  // hold, so the element and the layout reach it together.
  private _holdAtTop = () => {
    if (this._holdOffset === 0) return false
    const offset = this._readElementOffset()
    // 1px for a fractional scrollTop.
    return (
      offset !== null && Math.min(offset, offset + this._holdOffset) < this.options.scrollMargin + 1
    )
  }
  private _flushHoldAtTop = () => {
    const win = this.targetWindow
    if (
      win === null ||
      this._wheelTimer === null ||
      this._edgeFlushFrame !== null ||
      !this._holdAtTop()
    ) {
      return
    }
    this._edgeFlushFrame = win.requestAnimationFrame(() => {
      this._edgeFlushFrame = win.requestAnimationFrame(() => {
        this._edgeFlushFrame = null
        // The reader can have turned back within the two frames.
        if (this._wheelTimer === null || !this._holdAtTop()) return
        win.clearTimeout(this._wheelTimer)
        this._wheelTimer = null
        this._flushHoldIfReady(true)
        this._retryClampedAdjustment()
      })
    })
  }

  // Write a held correction once a write is possible, from the scroll
  // handler, the touch tail timer, the wheel timer, the frame at the top
  // (`_flushHoldAtTop`), a command's start, `_willUpdate` and a resize
  // notify. The rows go back to layout coordinates and the total grows by
  // the hold in a notify issued before the write, so the sizer can take the
  // position and both commit in the paint the write lands in. `sync` is
  // false only where the caller already runs inside the consumer's commit
  // (`_willUpdate`), where an update it schedules commits before paint
  // anyway. A command's start passes true, although `_willUpdate` can reach
  // it too (a follow on append).
  private _flushHoldIfReady = (sync: boolean) => {
    if (this._holdOffset === 0 || !this._canFlushHold()) return
    this._holdOffset = 0
    // A held shrink can leave the layout position above the top; the
    // element clamps that to 0 without an event to say so (#1229).
    if (this.scrollOffset !== null && this.scrollOffset < 0) {
      this.scrollOffset = 0
    }
    this.notify(sync)
    // A command whose write has not been reported back yet owns the target:
    // `scrollOffset` is still the pre-command position until its read-back,
    // and a command that closes the touch tail makes a write possible with
    // no scroll event in between, so this flush can run first.
    const target = this.getCommandWrittenOffset() ?? this.getScrollOffset()
    // A consumer that sizes the container after this write gets the retry
    // (#1258).
    this._clampedAdjustment = this._clampedBy(target)
    this._scrollToOffset(target)
  }

  private _canFlushHold(): boolean {
    if (!this.scrollElement || !this.options.enabled) return false
    // Let a travelling smooth scroll land first (see `_willUpdate`).
    return this._canWriteScroll() && this.scrollState?.phase !== 'smooth'
  }

  // Lattice (ADR 0030): set `isUserScrolling`, and tell the consumer when it changes.
  private _setUserScrolling(value: boolean) {
    if (this.isUserScrolling === value) return
    this.isUserScrolling = value
    this.options.onUserScrollChange(this, value)
  }

  // Lattice (ADR 0030): a scroll command runs. It ends at its target, at a scroll of the user,
  // or after the safety valve of `reconcileScroll`.
  get hasScrollCommand(): boolean {
    return this.scrollState !== null
  }

  private rafId: number | null = null
  private scheduleScrollReconcile() {
    if (!this.targetWindow) {
      this.scrollState = null
      return
    }
    if (this.rafId != null) return
    this.rafId = this.targetWindow.requestAnimationFrame(() => {
      this.rafId = null
      this.reconcileScroll()
    })
  }
  private getScrollStateTarget(state: ScrollState) {
    const offsetInfo = state.toEnd
      ? ([Math.max(this.getMaxScrollOffset(), 0)] as const)
      : state.index != null
        ? this.getOffsetForIndex(state.index, state.align)
        : undefined
    return offsetInfo ? offsetInfo[0] : state.lastTargetOffset
  }
  private reconcileScroll() {
    if (!this.scrollState) return

    const el = this.scrollElement
    if (!el) return

    // Safety valve: bail out if reconciliation has been running too long
    const MAX_RECONCILE_MS = 5000
    if (this.now() - this.scrollState.startedAt > MAX_RECONCILE_MS) {
      this.scrollState = null
      return
    }

    // Nothing to reconcile until the tail closes and the command is written;
    // only the safety valve above applies.
    if (this.scrollState.phase !== 'queued') this._reconcileTarget(this.scrollState)

    // Always reschedule while scrollState is active to guarantee
    // the safety valve timeout runs even if no scroll events fire
    // (e.g. no-op scrollToFn, detached element)
    if (this.scrollState) this.scheduleScrollReconcile()
  }

  // Lattice: the parts of `reconcileScroll`.
  private _reconcileTarget(state: ScrollState) {
    // A resize since the last render leaves measurementsCache stale until
    // something reads getMeasurements(); rebuild it (memoized) so an index
    // target reflects it even when no render ran in between.
    this.getMeasurements()
    const targetOffset = this.getScrollStateTarget(state)
    const targetChanged = targetOffset !== state.lastTargetOffset

    if (!targetChanged && approxEqual(targetOffset, this.getScrollOffset())) {
      this._settleAt(state, targetOffset)
      return
    }
    state.stableFrames = 0
    if (targetChanged) this._retarget(state, targetOffset)
  }

  // The scroll is at its target: retire the command when it stays there.
  private _settleAt(state: ScrollState, targetOffset: number) {
    // Index targets can still depend on cached sizes during the first rAF,
    // which runs before ResizeObserver delivers pending measurements. Wait
    // another frame (two when measurements are themselves deferred to rAF)
    // before retiring an index scroll. Absolute offsets don't need this wait.
    const STABLE_FRAMES =
      state.index == null ? 1 : this.options.useAnimationFrameWithResizeObserver ? 3 : 2
    // At the target: a travelling smooth scroll has landed, and a
    // finishing one is now an instant scroll.
    if (state.phase === 'smooth') {
      state.phase = 'smoothLanded'
    } else if (state.phase === 'smoothFinishing') {
      state.phase = 'instant'
    }
    state.stableFrames++
    if (state.stableFrames < STABLE_FRAMES) return
    // Final-pass exact landing. The reconcile-stable check uses a 1.01px
    // tolerance (approxEqual) so we don't fight subpixel browser rounding
    // during the converging phase. Once we're definitively settled,
    // commit the exact target so consumers calling scrollToIndex(N)
    // end up at the EXACT computed position of item N — matching
    // virtuoso's 0px landing accuracy rather than our prior 0.5-1px.
    if (this.getScrollOffset() !== targetOffset) {
      this._scrollToOffset(targetOffset, { behavior: 'auto' })
    }
    this.scrollState = null
  }

  // When the target moves during smooth scroll (because items came into
  // view and got measured, shifting positions), the original logic was
  // to immediately snap to 'auto' — visibly jarring on long
  // scroll-to-index calls. Now: keep smooth while we're still far
  // (more than a viewport) from the new target. Only fall back to
  // 'auto' for the final approach, so the user sees one continuous
  // motion that smoothly adjusts its endpoint as measurements arrive.
  private _retarget(state: ScrollState, targetOffset: number) {
    const viewport = this.getSize() || 600
    const distance = Math.abs(targetOffset - this.getScrollOffset())
    const keepSmooth = isSmoothScroll(state) && distance > viewport

    state.lastTargetOffset = targetOffset
    if (keepSmooth) {
      // A smooth retarget travels again, so its intermediate scroll
      // events must not read as an external scroll away from the target.
      state.phase = 'smooth'
    } else if (state.phase === 'smooth') {
      // The final approach is instant, but the animation can still report.
      state.phase = 'smoothFinishing'
    } else if (state.phase === 'smoothLanded') {
      state.phase = 'instant'
    }
    // 'smoothFinishing' stays as it is (its animation may still report)
    // until reconcile sees it at the target; 'instant' stays instant.

    this._scrollToOffset(targetOffset, { behavior: keepSmooth ? 'smooth' : 'auto' })
  }

  private getSize = () => {
    if (!this.options.enabled) {
      this.scrollRect = null
      return 0
    }

    this.scrollRect = this.scrollRect ?? this.options.initialRect

    return this.scrollRect[this.options.horizontal ? 'width' : 'height']
  }

  private getScrollOffset = () => {
    if (!this.options.enabled) {
      this.scrollOffset = null
      return 0
    }

    this.scrollOffset =
      this.scrollOffset ??
      (typeof this.options.initialOffset === 'function'
        ? this.options.initialOffset(this)
        : this.options.initialOffset)

    return this.scrollOffset
  }

  private getMeasurementOptions = memo(
    () => [
      this.options.count,
      this.options.paddingStart,
      this.options.scrollMargin,
      this.options.getItemKey,
      this.options.enabled,
      this.options.lanes,
      this.options.laneAssignmentMode,
      this.options.gap,
    ],
    () => {
      const {
        count,
        paddingStart,
        scrollMargin,
        getItemKey,
        enabled,
        lanes,
        laneAssignmentMode,
        gap,
      } = this.options
      const lanesChanged = this.prevLanes !== undefined && this.prevLanes !== lanes

      if (lanesChanged) {
        // Set flag for getMeasurements to handle
        this.lanesChangedFlag = true
      }

      this.prevLanes = lanes
      this.pendingMin = null

      return {
        count,
        paddingStart,
        scrollMargin,
        getItemKey,
        enabled,
        lanes,
        laneAssignmentMode,
        gap,
      }
    },
    {
      key: false,
    },
  )

  private isIndexInRange = (index: number): boolean => index >= 0 && index < this.options.count

  // Lattice: the parts of `getMeasurements`. A list can have a million items, so the work for each
  // item makes no object but the item: the lanes are in one `LaneEnds` for the whole build.
  private _clearMeasurements() {
    this.measurementsCache = []
    this._singleLaneMeasurements = null
    this.itemSizeCache.clear()
    this.laneAssignments.clear()
  }

  // Bring the caches to the new count and lanes. Returns the first index to build again.
  private _prepareRebuild(count: number): number {
    this._trimLaneAssignments(count)

    // ✅ Force complete recalculation when lanes change
    if (this.lanesChangedFlag) {
      this.lanesChangedFlag = false // Reset immediately
      this.lanesSettling = true // Start settling period
      this._clearMeasurements()
      // Force min = 0 on the rebuild
      this.pendingMin = null
    }

    this._restoreMeasurements()

    // During lanes settling, ignore pendingMin to prevent repositioning
    const min = this.lanesSettling ? 0 : (this.pendingMin ?? 0)
    this.pendingMin = null

    // ✅ End settling period when cache is fully built
    if (this.lanesSettling && this.measurementsCache.length === count) {
      this.lanesSettling = false
    }
    return min
  }

  // Clean up stale lane cache entries when count decreases
  private _trimLaneAssignments(count: number) {
    if (this.laneAssignments.size <= count) return
    for (const index of this.laneAssignments.keys()) {
      if (index >= count) {
        this.laneAssignments.delete(index)
      }
    }
  }

  private _restoreMeasurements() {
    // Don't restore from initialMeasurementsCache during lane changes
    // as it contains stale lane assignments from the previous lane count
    if (
      this.initialMeasurementsCacheApplied ||
      this.measurementsCache.length > 0 ||
      this.lanesSettling
    ) {
      return
    }
    this.initialMeasurementsCacheApplied = true
    this.measurementsCache = this.options.initialMeasurementsCache
    this.measurementsCache.forEach(item => {
      this.itemSizeCache.set(item.key, item.size)
    })
  }

  // ─── Fast path: single-lane lazy materialization ────────────────────
  // For lanes === 1 (the default and most common case), skip the
  // per-item VirtualItem object allocation. We write start/size pairs
  // into a Float64Array and return a Proxy that builds VirtualItem
  // objects on demand (only the indices a consumer actually reads).
  private _measureSingleLane(
    { count, paddingStart, scrollMargin, getItemKey, gap }: MeasurementOptions,
    min: number,
  ): Array<VirtualItem> {
    const itemSizeCache = this.itemSizeCache
    const flat = this._flatFor(count, min)
    const items: Array<Key | VirtualItem> =
      min === 0 ? new Array(count) : this._singleLaneMeasurements!.items.slice()

    let runningStart: number
    if (min === 0) {
      runningStart = paddingStart + scrollMargin
    } else {
      // Continue from where we left off
      const prevIdx = min - 1
      runningStart = flat[prevIdx * 2]! + flat[prevIdx * 2 + 1]! + gap
    }

    for (let i = min; i < count; i++) {
      const key = getItemKey(i)
      items[i] = key
      const size = itemSizeCache.get(key) ?? this.options.estimateSize(i)
      flat[i * 2] = runningStart
      flat[i * 2 + 1] = size
      runningStart += size + gap
    }

    this._singleLaneMeasurements = { flat, items }
    return createLazyMeasurementsView(items, flat)
  }

  // Reuse flat backing if large enough; else grow (preserving data
  // before `min` to mirror the slice-and-rebuild contract).
  private _flatFor(count: number, min: number): Float64Array {
    const need = count * 2
    const flat = this._singleLaneMeasurements?.flat
    if (flat && flat.length >= need) return flat
    const next = new Float64Array(need)
    if (flat && min > 0) next.set(flat.subarray(0, min * 2))
    return next
  }

  private _measureLanes(
    { count, paddingStart, scrollMargin, getItemKey, lanes, gap }: MeasurementOptions,
    min: number,
  ): Array<VirtualItem> {
    const itemSizeCache = this.itemSizeCache
    const measurements = this.measurementsCache.slice(0, min)
    const ends = laneEndsOf(measurements, lanes)

    for (let i = min; i < count; i++) {
      const key = getItemKey(i)

      // Check for cached lane assignment
      const cachedLane = this.laneAssignments.get(i)
      const seeds = cachedLane === undefined && ends.filled < lanes
      const lane = cachedLane ?? nextLane(ends, i)
      const previous = seeds ? undefined : measurements[ends.lastIndex[lane]!]
      const start = previous ? previous.end + gap : paddingStart + scrollMargin
      if (cachedLane === undefined) this._keepLane(i, lane, key)

      const size = itemSizeCache.get(key) ?? this.options.estimateSize(i)
      const end = start + size
      measurements[i] = { index: i, start, size, end, key, lane }
      extendLane(ends, lane, i, end)
    }

    return measurements
  }

  // Cache a lane that `_measureLanes` chose, when it is final.
  private _keepLane(index: number, lane: number, key: Key) {
    if (this.options.laneAssignmentMode === 'estimate' || this.itemSizeCache.has(key)) {
      this.laneAssignments.set(index, lane)
    }
  }

  private getMeasurements = memo(
    () => [this.getMeasurementOptions(), this.itemSizeCacheVersion],
    (measurementOptions, itemSizeCacheVersion) => {
      this.builtMeasurementOptions = measurementOptions
      this.builtItemSizeCacheVersion = itemSizeCacheVersion
      this.pendingResizes = []
      if (!measurementOptions.enabled) {
        this._clearMeasurements()
        this.initialMeasurementsCacheApplied = false
        return []
      }

      const min = this._prepareRebuild(measurementOptions.count)
      const measurements =
        measurementOptions.lanes === 1
          ? this._measureSingleLane(measurementOptions, min)
          : this._measureLanes(measurementOptions, min)
      this.measurementsCache = measurements
      return measurements
    },
    {
      key: DEV && 'getMeasurements',
      debug: () => this.options.debug,
    },
  )

  calculateRange = memo(
    () => [
      this.getMeasurements(),
      this.getSize(),
      this.getScrollOffset(),
      // scrollOffset is measured in the scroll element and the layout total
      // from the list start, so the list ends scrollMargin further down.
      this._getLayoutTotalSize() + this.options.scrollMargin,
      this._trailing,
      this.options.lanes,
    ],
    (measurements, outerSize, scrollOffset, listEnd) => {
      if (measurements.length === 0 || outerSize === 0) {
        this.range = null
        return null
      }
      // Until the element reports a clamped position (the list shrank, a
      // rubber-band bounce), the offset can sit past the last row, which
      // would leave only that row in the range. The element ends `trailing`
      // past the list where other content follows it, and an offset up to
      // there is where the element is.
      const maxScrollOffset = Math.max(listEnd + this._trailing - outerSize, 0)
      const offset = Math.min(scrollOffset, maxScrollOffset)
      const { lanes } = this.options
      // Pass the typed array so binary search + forward-walk can read
      // start/end directly from Float64Array, skipping the Proxy traps.
      const flat = this._singleLaneMeasurements?.flat
      this.range =
        lanes === 1 && flat != null
          ? singleLaneRange(flat, measurements.length, offset, outerSize)
          : lanesRange(measurements, lanes, offset, outerSize)
      return this.range
    },
    {
      key: DEV && 'calculateRange',
      debug: () => this.options.debug,
    },
  )

  getVirtualIndexes = memo(
    () => {
      let startIndex: number | null = null
      let endIndex: number | null = null
      const range = this.calculateRange()
      if (range) {
        startIndex = range.startIndex
        endIndex = range.endIndex
      }
      this.maybeNotify.updateDeps([this.isScrolling, startIndex, endIndex])
      return [
        startIndex,
        endIndex,
        this.options.rangeExtractor,
        this.options.overscan,
        this.options.count,
        this.options.lanes,
      ]
    },
    (startIndex, endIndex) => {
      const { rangeExtractor, overscan, count, lanes } = this.options
      return startIndex === null || endIndex === null
        ? []
        : rangeExtractor({
            startIndex,
            endIndex,
            overscan,
            count,
            lanes,
          })
    },
    {
      key: DEV && 'getVirtualIndexes',
      debug: () => this.options.debug,
    },
  )

  indexFromElement = (node: TItemElement) => {
    const attributeName = this.options.indexAttribute
    const indexStr = node.getAttribute(attributeName)

    if (!indexStr) {
      console.warn(`Missing attribute name '${attributeName}={index}' on measured element.`)
      return -1
    }

    return parseInt(indexStr, 10)
  }

  /**
   * Determines if an item at the given index should be measured during smooth scroll.
   * During smooth scroll, only items within a buffer range around the target are measured
   * to prevent items far from the target from pushing it away.
   */
  private shouldMeasureDuringScroll = (index: number): boolean => {
    // No scroll state or not smooth scroll - always allow measurements
    if (!isSmoothScroll(this.scrollState)) {
      return true
    }

    const scrollIndex =
      this.scrollState.index ??
      this.getVirtualItemForOffset(this.scrollState.lastTargetOffset)?.index

    if (scrollIndex !== undefined && this.range) {
      // Allow measurements within a buffer range around the scroll target
      const bufferSize = Math.max(
        this.options.overscan,
        Math.ceil((this.range.endIndex - this.range.startIndex) / 2),
      )
      const minIndex = Math.max(0, scrollIndex - bufferSize)
      const maxIndex = Math.min(this.options.count - 1, scrollIndex + bufferSize)
      return index >= minIndex && index <= maxIndex
    }

    return true
  }

  private dropDisconnected = () => {
    this.elementsCache.forEach((cached, key) => {
      if (!cached.isConnected) {
        this.observer.unobserve(cached)
        this.elementsCache.delete(key)
      }
    })
  }

  private _dropAfterRender() {
    // A framework clears the ref before it detaches the element, so the row
    // that is unmounting is still connected here. A render in a microtask of
    // a ResizeObserver delivery (Vue does this) detaches it before the
    // browser gathers the next observations, and a detached row that is
    // still observed at that point makes the browser report a loop error.
    // Check again once the render is done.
    if (!this._dropQueued) {
      this._dropQueued = true
      queueMicrotask(() => {
        this._dropQueued = false
        this.dropDisconnected()
      })
    }
  }

  measureElement = (node: TItemElement | null) => {
    if (!node) {
      this.dropDisconnected()
      this._dropAfterRender()
      return
    }

    const index = this.indexFromElement(node)
    if (!this.isIndexInRange(index)) return

    const key = this.options.getItemKey(index)
    this._observeRow(key, node)

    // Sync-measure when idle (initial render) or during programmatic scrolling
    // (scrollToIndex/scrollToOffset) where reconcileScroll needs sizes in the same frame.
    // During normal user scrolling, skip sync measurement — the RO callback handles it async.
    // Skip nodes that aren't attached yet: they have no layout and would be
    // cached as 0. Vue calls function refs during patch, before the parent is
    // inserted. The node is observed above, so the RO reports its size once
    // it's connected.
    if (
      node.isConnected &&
      (!this.isScrolling || this.scrollState) &&
      this.shouldMeasureDuringScroll(index)
    ) {
      this.resizeItem(index, this.options.measureElement(node, undefined, this))
    }
  }

  private _observeRow(key: Key, node: TItemElement) {
    const prevNode = this.elementsCache.get(key)
    if (prevNode === node) return
    if (prevNode) {
      this.observer.unobserve(prevNode)
    }
    this.observer.observe(node)
    this.elementsCache.set(key, node)
  }

  // How far the resizes of this batch before `index` moved its start, in the layout that is
  // built. Where that is not known, rebuild the layout: the shift is then 0.
  private _pendingShift(index: number): number {
    if (!this._knowsPendingShift()) {
      this.getMeasurements()
      return 0
    }
    let shift = 0
    for (const resize of this.pendingResizes) {
      if (resize.index < index) shift += resize.delta
    }
    return shift
  }

  private _knowsPendingShift(): boolean {
    if (this.options.lanes !== 1 || this._singleLaneMeasurements === null) return false
    if (this.shouldAdjustScrollPositionOnItemSizeChange !== undefined) return false
    return !this.lanesChangedFlag && !this.lanesSettling && this._onlyResizesAreNew()
  }

  // The pending resizes are all that changed since the layout was built.
  private _onlyResizesAreNew(): boolean {
    return (
      this.getMeasurementOptions() === this.builtMeasurementOptions &&
      this.itemSizeCacheVersion === this.builtItemSizeCacheVersion + this.pendingResizes.length
    )
  }

  // Ask the predicate of the consumer whether a resize moves the scroll position.
  private _customAdjust(index: number, { key, start, size }: BuiltRow, delta: number): boolean {
    // The callback expects a VirtualItem; build one lazily only
    // when the consumer actually supplied a custom predicate.
    const item = this.measurementsCache[index] ?? {
      index,
      key,
      start,
      size,
      end: start + size,
      lane: 0,
    }
    return this.shouldAdjustScrollPositionOnItemSizeChange!(item, delta, this)
  }

  resizeItem = (index: number, size: number) => {
    if (!this.isIndexInRange(index)) return

    // Options can change before the next render rebuilds the measurements.
    // Use the current item position and estimate when deciding whether this
    // resize needs a scroll correction.
    if (this.getMeasurementOptions() !== this.builtMeasurementOptions) {
      this.getMeasurements()
    }

    // An earlier entry in this ResizeObserver batch moved `scrollOffset`.
    // Outside a batch its sync notify would have re-rendered and rebuilt the
    // caches read below; rebuild them here so the anchoring check compares
    // this item's current start, not a stale one, against the adjusted
    // offset (#1218). Without a scroll move, the caches are exactly as stale
    // as they were before batching, so skip the rebuild.
    const startShift = this._resizeBatch?.sync ? this._pendingShift(index) : 0

    const row = this._builtRow(index, startShift)
    if (!row) return
    const previousSize = this.itemSizeCache.get(row.key) ?? row.size
    if (size === previousSize) this._cacheMeasuredLane(index)
    else this._applyResize({ index, row, previousSize, size })
  }

  // Lattice: the parts of `resizeItem`. The key, start and size of a row in the layout that is
  // built.
  private _builtRow(index: number, startShift: number): BuiltRow | undefined {
    // Fast field reads. For lanes===1 we read raw start/size from the flat
    // typed array, avoiding a Proxy.get + VirtualItem allocation per call.
    // For lanes>1 we fall back to the cached VirtualItem array.
    const flat = this._singleLaneMeasurements?.flat
    if (this.options.lanes !== 1 || flat == null) return this.measurementsCache[index]
    return {
      key: this.options.getItemKey(index),
      start: flat[index * 2]! + startShift,
      size: flat[index * 2 + 1]!,
    }
  }

  private _applyResize(resize: RowResize) {
    const delta = resize.size - resize.previousSize
    const wasAtEnd =
      this.options.anchorTo === 'end' &&
      !isSmoothScroll(this.scrollState) &&
      this.getVirtualDistanceFromEnd() <= this.options.scrollEndThreshold
    const prevTotalSize = wasAtEnd ? this._getLayoutTotalSize() : 0
    const shouldAdjustScroll = this._shouldAdjustScroll(resize, delta)

    this._recordResize(resize, delta)

    // Before a command's read-back, an index or end target is retargeted
    // from fresh measurements by reconcileScroll next frame; an offset
    // target lands where it was written and the delta is not applied.
    let adjustedSync = false
    if (!this._awaitingCommandReadBack()) {
      if (wasAtEnd) {
        adjustedSync = this.applyScrollAdjustment(this._getLayoutTotalSize() - prevTotalSize)
      } else if (shouldAdjustScroll) {
        adjustedSync = this.applyScrollAdjustment(delta)
      }
    }
    this._notifyAfterResize(adjustedSync)
  }

  // Whether a resize moves the scroll position, so that the rows in view stay where they are.
  private _shouldAdjustScroll({ index, row, previousSize }: RowResize, delta: number): boolean {
    const scrollOffset = this.getScrollOffset()
    if (isSmoothScroll(this.scrollState)) return false
    if (this.shouldAdjustScrollPositionOnItemSizeChange !== undefined) {
      return this._customAdjust(index, row, delta)
    }
    // Default anchoring predicate (used unless the consumer supplies a
    // custom shouldAdjustScrollPositionOnItemSizeChange).
    if (!this.itemSizeCache.has(row.key)) {
      // First measurement: compensate any item whose top sits above the
      // fold — the estimate→actual delta must be corrected regardless of
      // scroll direction, since the whole estimated block was above it.
      return row.start < scrollOffset
    }
    // Re-measurement: only compensate an item that is ENTIRELY above the
    // fold. An item that merely *spans* the fold (top above, bottom
    // below — e.g. a streaming chat message growing at its bottom)
    // changes size *below* the anchor point, so shifting scrollTop by the
    // delta would drag the viewport downward on every growth (#1218).
    // Also skip during backward scroll to avoid the "items jump while
    // scrolling up" cascade.
    return row.start + previousSize <= scrollOffset && this.scrollDirection !== 'backward'
  }

  private _recordResize({ index, row, size }: RowResize, delta: number) {
    if (this.pendingMin === null || index < this.pendingMin) {
      this.pendingMin = index
    }
    this.itemSizeCache.set(row.key, size)
    this.itemSizeCacheVersion++
    this.pendingResizes.push({ index, delta })
  }

  // When we just moved `scrollTop` to compensate for an above-viewport
  // resize, the grown item transforms must commit in the SAME frame as
  // that write. `applyScrollAdjustment` writes `scrollTop` synchronously
  // inside this ResizeObserver callback, but an async `notify` schedules
  // the transform render for a later commit — so the browser can paint
  // one frame with the new `scrollTop` and the old positions, and the
  // viewport visibly jumps by `delta` before snapping back (#1227). A
  // synchronous notify flushes the render in this same callback, so both
  // land in one paint. When nothing moved (or the write was deferred on
  // iOS), keep the cheaper async notify.
  private _notifyAfterResize(adjustedSync: boolean) {
    if (this._resizeBatch) {
      // Inside a ResizeObserver callback: notify once after every entry
      // is measured, synchronously if any of them moved `scrollTop`.
      this._resizeBatch.notify = true
      this._resizeBatch.sync ||= adjustedSync
      return
    }
    this._notifyResize(adjustedSync)
  }

  private _cacheMeasuredLane(index: number) {
    if (
      this.options.lanes > 1 &&
      !this.options.useCachedMeasurements &&
      !this.laneAssignments.has(index)
    ) {
      // Measured at its estimate, so no rebuild will cache its lane. A single
      // lane has none to cache, a size under useCachedMeasurements is not a
      // measurement, and a lane already cached (as always in 'estimate' mode)
      // must not change.
      const item = this.getMeasurements()[index]
      if (item) this.laneAssignments.set(index, item.lane)
    }
  }

  getVirtualItems = memo(
    () => [this.getVirtualIndexes(), this.getMeasurements(), this._holdOffset],
    (indexes, measurements, hold) => {
      const virtualItems: Array<VirtualItem> = []

      for (let k = 0, len = indexes.length; k < len; k++) {
        const i = indexes[k]!
        const measurement = measurements[i]!

        // A held correction is exposed as a shift of every row (see
        // `_holdOffset`); the layout itself is untouched.
        virtualItems.push(
          hold === 0
            ? measurement
            : {
                ...measurement,
                start: measurement.start - hold,
                end: measurement.end - hold,
              },
        )
      }

      return virtualItems
    },
    {
      key: DEV && 'getVirtualItems',
      debug: () => this.options.debug,
    },
  )

  getVirtualItemForOffset = (offset: number) => {
    const measurements = this.getMeasurements()
    if (measurements.length === 0) {
      return undefined
    }
    // Same fast-path as calculateRange: read start values directly from the
    // typed array during binary search to skip the Proxy.get materialization
    // per probe.
    const flat = this._singleLaneMeasurements?.flat
    const useFlat = this.options.lanes === 1 && flat != null
    const idx = findNearestBinarySearch(
      0,
      measurements.length - 1,
      useFlat ? (i: number) => flat[i * 2]! : (i: number) => notUndefined(measurements[i]).start,
      offset,
    )
    return notUndefined(measurements[idx])
  }

  // Record the element's max, in layout coordinates, as one a command's
  // pending instant write may be clamped to (see `lowMaxes` on
  // `pendingWrite`). Called where the sizer can have been committed: after
  // a notify, for a consumer that sizes it in `onChange`, and in
  // `_willUpdate`. The element cannot clamp below its own 0, which is the
  // hold in layout coordinates.
  private _noteClampMax = () => {
    if (!this._awaitingCommandReadBack()) return
    const elementMax = this._elementMaxScrollOffset()
    if (elementMax === null) return
    const write = this.pendingWrite!
    const max = Math.max(elementMax, 0) + this._holdOffset
    if (max >= write.target) return
    const lowMaxes = (write.lowMaxes ??= [])
    if (lowMaxes[lowMaxes.length - 1] !== max) lowMaxes.push(max)
  }

  // The element's scroll range in layout coordinates: while a correction is
  // held the sizer is short by the hold, so the element's own max is too.
  private getMaxScrollOffset = () => (this._elementMaxScrollOffset() ?? 0) + this._holdOffset

  // An element position in layout coordinates: how far the layout position
  // is ahead of the element. The element is `_holdOffset` behind while a
  // correction is held, and a prepend's anchor delta behind from
  // `setOptions` (which moved `scrollOffset` by it) until `_willUpdate`
  // writes or holds it. Writes (`_scrollToOffset`) and the clamp record
  // (`_clampedBy`) deliberately subtract the hold alone, not this whole
  // lead: by the time they run, the anchor delta is already in
  // `scrollOffset`, and writing that layout position is what closes it.
  private _toLayoutOffset = (elementOffset: number) => {
    let offset = elementOffset + this._holdOffset
    if (this.pendingScrollAnchor?.kind === 'anchor') {
      offset += this.pendingScrollAnchor.delta
    }
    return offset
  }

  private _readTrailing = (elementMax: number | null) => {
    if (elementMax === null) return
    const trailing = elementMax + this.getSize() - this._drawnListEnd
    this._trailing = trailing > 0 ? trailing : 0
  }

  // The element's own scroll range, or null where it cannot be read (no
  // element, or a bare test double without `scrollHeight` / `document`).
  private _elementMaxScrollOffset = (): number | null => {
    const max = this._readRawElementMax()
    if (max === null) return null
    const scale = this._scrollScale()
    return scale ? toVirtualOffset(max, scale.size) : max
  }

  private _readRawElementMax = (): number | null => {
    const el = this.scrollElement
    if (el === null) return null
    if ('scrollHeight' in el) {
      return this.options.horizontal
        ? el.scrollWidth - el.clientWidth
        : el.scrollHeight - el.clientHeight
    }
    if ('document' in el) {
      const doc = el.document.documentElement
      return this.options.horizontal
        ? doc.scrollWidth - el.innerWidth
        : doc.scrollHeight - el.innerHeight
    }
    return null
  }

  // Stop a running fling, then call `done`: the momentum does not survive
  // the element losing its overflow for a frame. Hidden and restored within
  // one task, iOS never sees the change and the fling carries on (27.0.1
  // iPhone); hidden for two frames, it stops at once, there and in Chrome on
  // Android. Nothing moves on screen. A second call while one is in progress
  // waits for the same frames. The app's inline value comes back, unless the
  // app set a new one meanwhile; `done` is then not called.
  private _momentumStop: { restore: () => boolean; done: () => void } | null = null
  private _stopMomentum = (done: () => void) => {
    const el = this.scrollElement
    const win = this.targetWindow
    if (el === null || win === null) return
    const scroller = ('document' in el ? el.document.scrollingElement : el) as HTMLElement | null
    // A test double may have no style to change.
    if (!scroller?.style) return
    if (this._momentumStop) {
      this._momentumStop.done = done
      return
    }
    const restore = hideOverflow(scroller, this.options.horizontal)
    if (restore === null) return
    const stop = { restore, done }
    this._momentumStop = stop
    win.requestAnimationFrame(() =>
      win.requestAnimationFrame(() => {
        // Already restored by `cleanup`, which also drops its command.
        if (this._momentumStop !== stop) return
        this._momentumStop = null
        // The command waits for the tail, as without the stop.
        if (stop.restore()) stop.done()
      }),
    )
  }

  // A compensation write past the element's current max (the sizer has not
  // grown yet) is clamped by the browser; record it for the retry (#1258).
  private _clampedBy = (target: number) => {
    const elementMax = this._elementMaxScrollOffset()
    if (elementMax === null) return null
    const maxAtWrite = elementMax + this._holdOffset
    return target > maxAtWrite + 0.5 ? { target, maxAtWrite } : null
  }

  private getVirtualDistanceFromEnd = () => {
    // `_getLayoutTotalSize()` measures the sizer, which starts `scrollMargin`
    // into the scroll content, while `getScrollOffset()` is measured from the
    // top of that content. Lift the total into the element's space before
    // subtracting, or the viewport reads `scrollMargin` px closer to the end
    // than it is and `getDistanceFromEnd()` disagrees by that much.
    return Math.max(
      this._getLayoutTotalSize() +
        this.options.scrollMargin -
        this.getSize() -
        this.getScrollOffset(),
      0,
    )
  }

  getDistanceFromEnd = () => {
    return Math.max(this.getMaxScrollOffset() - this.getScrollOffset(), 0)
  }

  isAtEnd = (threshold = this.options.scrollEndThreshold) => {
    return this.getDistanceFromEnd() <= threshold
  }

  getOffsetForAlignment = (toOffset: number, align: ScrollAlignment, itemSize = 0) => {
    if (!this.scrollElement) return 0

    const size = this.getSize()
    const scrollOffset = this.getScrollOffset()

    if (align === 'auto') {
      align = toOffset >= scrollOffset + size ? 'end' : 'start'
    }

    if (align === 'center') {
      // When aligning to a particular item (e.g. with scrollToIndex),
      // adjust offset by the size of the item to center on the item
      toOffset += (itemSize - size) / 2
    } else if (align === 'end') {
      toOffset -= size
    }

    const maxOffset = this.getMaxScrollOffset()

    return Math.max(Math.min(maxOffset, toOffset), 0)
  }

  // The edge that an item is past or behind, or null for an item in view.
  private _nearestAlign(item: VirtualItem): 'start' | 'end' | null {
    const size = this.getSize()
    const scrollOffset = this.getScrollOffset()
    if (item.end >= scrollOffset + size - this.options.scrollPaddingEnd) return 'end'
    if (item.start <= scrollOffset + this.options.scrollPaddingStart) return 'start'
    return null
  }

  getOffsetForIndex = (index: number, align: ScrollAlignment = 'auto') => {
    index = Math.max(0, Math.min(index, this.options.count - 1))

    // Not `measurementsCache`: that field is only rebuilt by getMeasurements,
    // so it lags a size change until the next render reads the items.
    const item = this.getMeasurements()[index]
    if (!item) return

    if (align === 'auto') {
      const nearest = this._nearestAlign(item)
      if (nearest === null) return [this.getScrollOffset(), align] as const
      align = nearest
    }

    if (align === 'end' && index === this.options.count - 1) {
      return [this._lastItemEndOffset(), align] as const
    }

    const toOffset = this._paddedEdge(item, align)
    return [this.getOffsetForAlignment(toOffset, align, item.size), align] as const
  }

  private _paddedEdge(item: VirtualItem, align: ScrollAlignment): number {
    return align === 'end'
      ? item.end + this.options.scrollPaddingEnd
      : item.start - this.options.scrollPaddingStart
  }

  // For the last item with 'end' alignment, use browser's actual max scroll
  // to account for borders/padding that aren't in our measurements (#1001),
  // but swap paddingEnd for scrollPaddingEnd so the last item lands where
  // any other end-aligned item would instead of overshooting past it (#1257).
  private _lastItemEndOffset(): number {
    const maxOffset = this.getMaxScrollOffset()
    const toOffset = maxOffset - this.options.paddingEnd + this.options.scrollPaddingEnd
    return Math.max(Math.min(toOffset, maxOffset), 0)
  }

  scrollToOffset = (
    toOffset: number,
    { align = 'start', behavior = 'auto' }: ScrollToOffsetOptions = {},
  ) => {
    this._startScroll(
      { index: null, align },
      this.getOffsetForAlignment(toOffset, align),
      behavior,
      'absolute',
    )
  }

  scrollToIndex = (
    index: number,
    { align: initialAlign = 'auto', behavior = 'auto' }: ScrollToIndexOptions = {},
  ) => {
    index = Math.max(0, Math.min(index, this.options.count - 1))

    const offsetInfo = this.getOffsetForIndex(index, initialAlign)
    // No target (an empty list), so nothing is written.
    if (!offsetInfo) return
    const [offset, align] = offsetInfo

    this._startScroll({ index, align }, offset, behavior, 'absolute')
  }

  scrollBy = (delta: number, { behavior = 'auto' }: ScrollToOffsetOptions = {}) => {
    // Build on a position we just wrote even before its scroll event arrives.
    // Clamp: a write past either edge that leaves the element where it was
    // fires no scroll event, so nothing would clear an unreachable offset.
    const offset = this.getOffsetForAlignment(
      (this.getCommandWrittenOffset() ?? this.getScrollOffset()) + delta,
      'start',
    )

    this._startScroll({ index: null, align: 'start' }, offset, behavior, 'relative')
  }

  scrollToEnd = ({ behavior = 'auto' }: ScrollToEndOptions = {}) => {
    if (this.options.count > 0) {
      // Target the browser's max scroll rather than the last item's end-align
      // offset, so paddingEnd is included and isAtEnd() holds afterwards.
      this._startScroll(
        { index: this.options.count - 1, align: 'end', toEnd: true },
        Math.max(this.getMaxScrollOffset(), 0),
        behavior,
        'absolute',
      )
      return
    }

    this.scrollToOffset(Math.max(this.getTotalSize() - this.getSize(), 0), {
      behavior,
    })
  }

  // Every scroll command starts here: it becomes the in-flight command,
  // writes its first target and leaves reconcile to retarget and retire it.
  //
  // Targets are layout offsets. A correction held for the wheel is written
  // before the command (below). One held for a touch or a bounce is not
  // dropped by a command: the write lands the element `_holdOffset` short
  // of the target, under the rows exposed shifted by the same amount, and
  // the flush moves both together once a write is possible. Unless the
  // target is less than the hold (below).
  //
  // An index or end target that is already at its offset starts a smooth
  // scroll as landed; an offset target never does, so its first scroll
  // event is read as the user's (see the scroll handler in `_willUpdate`).
  private _startScroll(
    target: Pick<ScrollState, 'index' | 'align' | 'toEnd'>,
    offset: number,
    behavior: ScrollBehavior,
    kind: 'absolute' | 'relative',
  ) {
    this._endWheelHold()
    // A new explicit command supersedes layout-driven work queued before it.
    // Clear both before any iOS deferral so a later commit/retry cannot
    // overwrite the user's newer scroll intent.
    this.pendingScrollAnchor = null
    this._clampedAdjustment = null

    const tail = this._iosGesture.tail()
    if (kind === 'absolute' && tail !== null) {
      if (tail === 'fling' && momentumOverridesWrites()) {
        this._queueBehindFling(target, offset, behavior)
        return
      }
      // The command takes over the scroll, so close the tail: the landing's
      // corrections then apply before paint, even for a command issued from
      // a tap handler inside the tail (#1250). On iOS 26 and earlier the
      // write stops the momentum. With a finger down the user owns the
      // scroll: leave it.
      this._iosGesture.end()
    }
    offset = this._releaseHoldAbove(offset)
    const atTarget = target.index != null && approxEqual(offset, this.getScrollOffset())
    this.scrollState = {
      ...target,
      startedAt: this.now(),
      lastTargetOffset: offset,
      stableFrames: 0,
      behavior,
      phase: initialScrollPhase(behavior, atTarget),
    }
    this._scrollToOffset(offset, { behavior })
    this.scheduleScrollReconcile()
  }

  // Lattice: the parts of `_startScroll`.
  private _endWheelHold() {
    // The command takes over from the wheel: end the wheel hold and write
    // what it held first. The command is written `_holdOffset` short of its
    // target, so under a hold larger than the target the element clamps at
    // 0, the command never sees its target and the flush after it writes
    // the old position. The command this one replaces must not keep the
    // hold back (`_flushHoldIfReady` waits for a smooth one).
    if (this._wheelTimer !== null && this.targetWindow) {
      this._clearWheelTimer()
      this.scrollState = null
      this._flushHoldIfReady(true)
    }
  }

  // Returns the target to write.
  private _releaseHoldAbove(offset: number): number {
    // A target less than the hold is out of the element's reach: written
    // the hold short, the write clamps at the element's 0, and the read-back
    // looks like a scroll away from the target (#1405). Write the hold first
    // where a write is possible now (the command has closed a tap's tail),
    // as for the wheel above. Its clamp retry would write over the command.
    // The target was clamped to a max that included the hold; a consumer
    // that commits the sizer after the notify leaves the element its old
    // max, so clamp it again, as for a command issued now. Reconcile
    // retargets an index or end target once the sizer grows.
    if (offset >= this._holdOffset || !this._canWriteScroll()) return offset
    this.scrollState = null
    this._flushHoldIfReady(true)
    this._clampedAdjustment = null
    return Math.min(offset, Math.max(this.getMaxScrollOffset(), 0))
  }

  private _queueBehindFling(
    target: Pick<ScrollState, 'index' | 'align' | 'toEnd'>,
    offset: number,
    behavior: ScrollBehavior,
  ) {
    // A write now would not end the fling: on iOS 27 it shows for one
    // frame and the fling carries on along its own path (#1307, step 3);
    // in Chrome on Android the fling carries on from the written
    // position. The command would be lost or overshot. Stop the fling
    // and write two frames later. Otherwise (no style to change, a
    // classic scrollbar, a finger down, a bounce) the tail stays open and
    // the command is written when it closes, ~150ms after the last
    // fling frame. The user taking over before the write (a drag, a
    // second flick, a finger stopping the fling) cancels the command
    // (see the scroll handler and `onTailClosed`). A relative command
    // (`scrollBy`) is not postponed: its target is taken from the
    // position at the call, which the fling leaves behind either way.
    this._stopMomentum(() => {
      const state = this.scrollState
      if (
        state?.phase !== 'queued' ||
        // A finger came down: it owns the scroll until it lifts.
        this._iosGesture.tail() !== 'fling' ||
        // In a bounce WebKit can drop the write (#1287): the tail
        // decides, as without the stop. (Not `flingCaught`: our stop
        // also ends the fling at speed, so a slow frame would read as
        // a catch and the tail would drop the command.)
        this._reportedOverscroll
      ) {
        return
      }
      this._iosGesture.end()
      this._flushHoldIfReady(true)
      this._writeAwaitingCommand()
    })
    this.scrollState = {
      ...target,
      startedAt: this.now(),
      lastTargetOffset: offset,
      stableFrames: 0,
      phase: 'queued',
      behavior,
      samples: [],
    }
    this.scheduleScrollReconcile()
  }

  // Drops the target of an in-flight scrollToIndex / scrollToOffset /
  // scrollBy / scrollToEnd so a user gesture can take over the viewport.
  // The scroll position is left untouched: writing it would stop iOS
  // momentum, and a real gesture already interrupts a native smooth scroll.
  cancelScroll = () => {
    if (this.rafId != null && this.targetWindow) {
      this.targetWindow.cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.scrollState = null
  }

  // The size the consumer gives the container: the layout's total, short by
  // a held correction so the rows exposed shifted by it still fill it (see
  // `_holdOffset`).
  getTotalSize = () => {
    const total = Math.max(this._getLayoutTotalSize() - this._holdOffset, 0)
    this._drawnListEnd = total + this.options.scrollMargin
    return total
  }

  private _layoutEnd(measurements: Array<VirtualItem>): number {
    const lastIdx = measurements.length - 1
    // If there are no measurements, include the scroll origin and start padding
    // If there is only one lane, use the last measurement's end
    // Otherwise find the maximum end value among all measurements
    if (lastIdx < 0) return this.options.scrollMargin + this.options.paddingStart
    if (this.options.lanes === 1) {
      // Fast path: read last item's end directly from the flat typed array
      // when available; avoids a Proxy.get + VirtualItem materialization
      // just to call getTotalSize (which React renders trigger every commit).
      const flat = this._singleLaneMeasurements?.flat
      return flat != null
        ? flat[lastIdx * 2]! + flat[lastIdx * 2 + 1]!
        : (measurements[lastIdx]?.end ?? 0)
    }
    return lanesEnd(measurements, this.options.lanes)
  }

  private _getLayoutTotalSize = () => {
    const measurements = this.getMeasurements()

    const end = this._layoutEnd(measurements)

    return Math.max(end - this.options.scrollMargin + this.options.paddingEnd, 0)
  }

  /**
   * Returns a snapshot of currently-measured items suitable for round-
   * tripping through state storage (sessionStorage, history, etc.) and
   * passing back as `initialMeasurementsCache` on remount. Pair with the
   * current `scrollOffset` to restore exact scroll position after navigation.
   *
   * Only items the consumer has actually rendered (and thus measured) appear
   * in the snapshot; unmeasured items will fall back to `estimateSize` on
   * restore. Returns an empty array if no items have been measured.
   */
  takeSnapshot = (): Array<VirtualItem> => {
    const snapshot: Array<VirtualItem> = []
    if (this.itemSizeCache.size === 0) return snapshot
    // Iterate measurementsCache only for indices whose key is in itemSizeCache
    // (i.e., have been measured). We build VirtualItem objects with the
    // current start/size/end so they can be persisted as plain data.
    const m = this.getMeasurements()
    for (const item of m) {
      if (item && this.itemSizeCache.has(item.key)) {
        // Force materialization (lazy path) and copy plain fields.
        snapshot.push({
          index: item.index,
          key: item.key,
          start: item.start,
          size: item.size,
          end: item.end,
          lane: item.lane,
        })
      }
    }
    return snapshot
  }

  private _scrollToOffset = (
    offset: number,
    { adjustments, behavior }: { adjustments?: number; behavior?: ScrollBehavior } = {},
  ) => {
    const write = {
      target: offset + (adjustments ?? 0),
      smooth: behavior === 'smooth',
    }
    this.pendingWrite = write
    // The element sits `_holdOffset` behind the layout while a correction
    // is held; `target` and the read-back stay in layout coordinates.
    const scale = this._scrollScale()
    if (scale) {
      // Lattice (ADR 0003): write the real offset of the virtual target.
      const real = scale.scrollTo(offset - this._holdOffset + (adjustments ?? 0))
      this.options.scrollToFn(real, { behavior }, this)
    } else {
      this.options.scrollToFn(offset - this._holdOffset, { behavior, adjustments }, this)
    }
    return write
  }

  // Where the in-flight command's last instant write put the element, until
  // its scroll event arrives; the rows on screen are still the ones rendered
  // for the old `scrollOffset`. Null after a smooth write (the element is
  // somewhere on the way) and without a command, so a write the browser
  // ignored (no read-back) does not outlive its command.
  private getCommandWrittenOffset = () =>
    this.scrollState !== null && this.pendingWrite !== null && !this.pendingWrite.smooth
      ? this.pendingWrite.target
      : null

  // A scroll command (or reconcile) wrote a new position that neither a
  // scroll event nor an eager update has reflected in `scrollOffset` yet.
  // The rows on screen were rendered for the old position, so "above the
  // viewport" means nothing against either offset: a correction decided now
  // would be written over the command. Compensation writes and the prepend
  // anchor sync update `scrollOffset` eagerly, and the hold's flush writes
  // exactly `scrollOffset`, so none of them count. Under a dragging finger
  // iOS ignores the write, so no read-back will come and the hold takes the
  // correction instead.
  private _awaitingCommandReadBack = () => {
    const writtenOffset = this.getCommandWrittenOffset()
    return (
      !(isIOSWebKit() && this._iosGesture.dragging()) &&
      writtenOffset !== null &&
      !approxEqual(writtenOffset, this.getScrollOffset())
    )
  }

  // An offset target (scrollToOffset, scrollBy) is a layout position. A
  // correction for content above the viewport moves the viewport's layout
  // position by `delta`, and the target moves with it, so reconcile sees the
  // command reached rather than waiting for a position it can never see
  // (#1307, step 5). Index and end targets are recomputed from the layout.
  private _followOffsetTarget = (delta: number) => {
    if (this.scrollState !== null && this.scrollState.index == null) {
      this.scrollState.lastTargetOffset += delta
    }
  }

  // Whether a command had landed where a prepend's anchor (`delta`, already
  // in `getScrollOffset()`) found the viewport: it has written (a `queued`
  // command has not, wherever the fling is), and reconcile has seen it at
  // its target or the viewport is where it last wrote. A correction since
  // then can have moved the viewport and the target together.
  private _landedBeforeAnchor = (state: ScrollState, delta: number) =>
    state.phase !== 'queued' &&
    (state.stableFrames > 0 || approxEqual(this.getScrollOffset() - delta, state.lastTargetOffset))

  // A prepend's anchor moves the viewport with the rows it shows. An offset
  // target moves with it. An index command that had landed is done: the
  // reader stays on the rows it was aimed at, and its index now names
  // others. An end target is still the end.
  private _followAnchor = (delta: number) => {
    this._followOffsetTarget(delta)
    const state = this.scrollState
    if (state?.index != null && !state.toEnd && this._landedBeforeAnchor(state, delta)) {
      this.scrollState = null
    }
  }

  measure = () => {
    // Reset pendingMin so the next getMeasurements rebuilds from index 0.
    // Without this, a prior resizeItem() that left pendingMin > 0 would
    // cause the rebuild to preserve stale items before that index.
    this.pendingMin = null
    this.itemSizeCache.clear()
    this.laneAssignments.clear() // Clear lane cache for full re-layout
    this.itemSizeCacheVersion++
    this.notify(false)
  }
}

const findNearestBinarySearch = (
  low: number,
  high: number,
  getCurrentValue: (i: number) => number,
  value: number,
) => {
  while (low <= high) {
    const middle = ((low + high) / 2) | 0
    const currentValue = getCurrentValue(middle)

    if (currentValue < value) {
      low = middle + 1
    } else if (currentValue > value) {
      high = middle - 1
    } else {
      return middle
    }
  }

  if (low > 0) {
    return low - 1
  } else {
    return 0
  }
}

// Monomorphic Float64Array variant — reads start values directly at stride
// 2 instead of through a getter closure. JITs the inner load to a typed-
// array bounds-check + load with no indirect call.
function findNearestBinarySearchFlat(flat: Float64Array, high: number, value: number) {
  let low = 0
  while (low <= high) {
    const middle = ((low + high) / 2) | 0
    const currentValue = flat[middle * 2]!

    if (currentValue < value) {
      low = middle + 1
    } else if (currentValue > value) {
      high = middle - 1
    } else {
      return middle
    }
  }
  return low > 0 ? low - 1 : 0
}

// Hot single-lane path: typed-array reads, no closures, no Proxy traps.
function singleLaneRange(
  flat: Float64Array,
  count: number,
  scrollOffset: number,
  outerSize: number,
) {
  const lastIndex = count - 1
  // handle case when item count is less than or equal to lanes
  if (count <= 1) return { startIndex: 0, endIndex: lastIndex }

  const startIndex = findNearestBinarySearchFlat(flat, lastIndex, scrollOffset)
  let endIndex = startIndex
  const limit = scrollOffset + outerSize
  while (endIndex < lastIndex && flat[endIndex * 2]! + flat[endIndex * 2 + 1]! < limit) {
    endIndex++
  }
  return { startIndex, endIndex }
}

// Lattice: the largest end of the lanes (`_layoutEnd`).
function lanesEnd(measurements: Array<VirtualItem>, lanes: number): number {
  const endByLane = Array<number | null>(lanes).fill(null)
  let endIndex = measurements.length - 1
  while (endIndex >= 0 && endByLane.some(val => val === null)) {
    const item = measurements[endIndex]!
    if (endByLane[item.lane] === null) {
      endByLane[item.lane] = item.end
    }

    endIndex--
  }

  return Math.max(...endByLane.filter((val): val is number => val !== null))
}

// Closure-based reads, for lanes > 1.
function lanesRange(
  measurements: Array<VirtualItem>,
  lanes: number,
  scrollOffset: number,
  outerSize: number,
) {
  const lastIndex = measurements.length - 1
  // handle case when item count is less than or equal to lanes
  if (measurements.length <= lanes) return { startIndex: 0, endIndex: lastIndex }

  const getStart = (index: number) => measurements[index]!.start
  let startIndex = findNearestBinarySearch(0, lastIndex, getStart, scrollOffset)
  let endIndex = startIndex
  if (lanes < 1) return { startIndex, endIndex }

  // Expand forward until we include the visible items from all lanes
  // which are closer to the end of the virtualizer window
  const endPerLane = Array(lanes).fill(0)
  while (endIndex < lastIndex && endPerLane.some(pos => pos < scrollOffset + outerSize)) {
    const item = measurements[endIndex]!
    endPerLane[item.lane] = item.end
    endIndex++
  }

  // Expand backward until we include all lanes' visible items
  // closer to the top
  const startPerLane = Array(lanes).fill(scrollOffset + outerSize)
  while (startIndex >= 0 && startPerLane.some(pos => pos >= scrollOffset)) {
    const item = measurements[startIndex]!
    startPerLane[item.lane] = item.start
    startIndex--
  }

  // Align startIndex to the beginning of its lane
  startIndex = Math.max(0, startIndex - (startIndex % lanes))
  // Align endIndex to the end of its lane
  endIndex = Math.min(lastIndex, endIndex + (lanes - 1 - (endIndex % lanes)))

  return { startIndex, endIndex }
}
