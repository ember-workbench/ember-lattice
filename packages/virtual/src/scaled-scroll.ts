// Spike S3 (ADR 0003): scaled scroll above the browser element height cap.
//
// The virtualizer works in virtual offsets (the full list size). The scroll element works in real
// offsets (`scrollTop`), and its sizer is never larger than the cap. Below the cap the two are
// the same. Above it, a ratio maps one to the other.

/** The largest sizer that Lattice gives a scroll element, in px. */
export const SAFE_MAX = 10_000_000

/** The browser's default line, for a wheel event in lines (Firefox). */
const WHEEL_LINE = 16
/** The browser's default arrow-key step. */
const ARROW_STEP = 40

export interface ScaledScrollSize {
  /** The full list size in px (the virtualizer's `getTotalSize()`). */
  totalSize: number
  /** The scroll element's client size in px. */
  viewportSize: number
  /** The largest sizer. The default is `SAFE_MAX`. */
  cap?: number
}

/** The size to give the sizer element: the total size, but not more than the cap. */
export const sizerSize = ({ totalSize, cap = SAFE_MAX }: ScaledScrollSize): number =>
  Math.min(totalSize, cap)

const ranges = (size: ScaledScrollSize) => ({
  virtualMax: Math.max(size.totalSize - size.viewportSize, 0),
  realMax: Math.max(sizerSize(size) - size.viewportSize, 0),
})

/** Virtual px for each real px. The ratio of the two scroll ranges, so both ends map exactly. */
export const scrollRatio = (size: ScaledScrollSize): number => {
  const { virtualMax, realMax } = ranges(size)
  return realMax > 0 && virtualMax > realMax ? virtualMax / realMax : 1
}

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max)

export const toRealOffset = (virtualOffset: number, size: ScaledScrollSize): number => {
  const { virtualMax, realMax } = ranges(size)
  const ratio = scrollRatio(size)
  if (ratio === 1) return virtualOffset
  const virtual = clamp(virtualOffset, virtualMax)
  // The end maps exactly; a division can be one ulp off.
  return virtual === virtualMax ? realMax : virtual / ratio
}

export const toVirtualOffset = (realOffset: number, size: ScaledScrollSize): number => {
  const { virtualMax, realMax } = ranges(size)
  const ratio = scrollRatio(size)
  if (ratio === 1) return realOffset
  const real = clamp(realOffset, realMax)
  return real === realMax ? virtualMax : real * ratio
}

/**
 * The scroll state of one scaled scroll element. The virtual offset is the truth: a write that
 * this object makes reads back as the same virtual offset, so wheel and key steps do not drift.
 * Only a scroll that this object did not write (a scrollbar drag) maps the real offset back.
 */
export class ScaledScroll {
  size: ScaledScrollSize
  virtualOffset = 0
  /** The element's real offset, as written or as last read. */
  realOffset = 0
  private _written: number | null = null

  constructor(size: ScaledScrollSize) {
    this.size = size
  }

  get scaled(): boolean {
    return scrollRatio(this.size) !== 1
  }

  /** The sizer element's size. */
  get sizerSize(): number {
    return sizerSize(this.size)
  }

  /**
   * Add this to an item's virtual start to get its real position in the sizer. It puts the item
   * at the virtual offset at the top of the viewport.
   */
  get shift(): number {
    return this.realOffset - this.virtualOffset
  }

  /** The virtual offset of a real offset, with no change to this object. */
  toVirtual(realOffset: number): number {
    // Our own write comes back rounded to the browser's precision: keep the exact offset.
    return this._isOwnWrite(realOffset)
      ? this.virtualOffset
      : toVirtualOffset(realOffset, this.size)
  }

  /** Read the element's `scrollTop` after a scroll event. Returns the virtual offset. */
  onScroll(realOffset: number): number {
    this.realOffset = realOffset
    if (!this._isOwnWrite(realOffset)) this._written = null
    this.virtualOffset = this.toVirtual(realOffset)
    return this.virtualOffset
  }

  private _isOwnWrite(realOffset: number): boolean {
    return this._written !== null && Math.abs(realOffset - this._written) < 1
  }

  /** Move to a virtual offset. Returns the real offset to write to `scrollTop`. */
  scrollTo(virtualOffset: number): number {
    this.virtualOffset = clamp(virtualOffset, ranges(this.size).virtualMax)
    this.realOffset = toRealOffset(this.virtualOffset, this.size)
    this._written = this.realOffset
    return this.realOffset
  }

  /** Move by a delta in virtual px. Returns the real offset to write to `scrollTop`. */
  scrollBy(delta: number): number {
    return this.scrollTo(this.virtualOffset + delta)
  }
}

/** A wheel event's vertical delta in px. `deltaMode` 1 is lines (Firefox), 2 is pages. */
export const wheelDelta = (
  { deltaY, deltaMode }: Pick<WheelEvent, 'deltaY' | 'deltaMode'>,
  viewportSize: number,
): number =>
  deltaMode === 1 ? deltaY * WHEEL_LINE : deltaMode === 2 ? deltaY * viewportSize : deltaY

/** A scroll key's delta in virtual px, or null for a key that does not scroll. */
export const keyDelta = (key: string, viewportSize: number): number | null => {
  switch (key) {
    case 'ArrowDown':
      return ARROW_STEP
    case 'ArrowUp':
      return -ARROW_STEP
    case 'PageDown':
      return viewportSize
    case 'PageUp':
      return -viewportSize
    case 'End':
      return Infinity
    case 'Home':
      return -Infinity
    default:
      return null
  }
}

/** The key of an event, with Space and Shift+Space as the page keys that they are. */
const pageKey = ({ key, shiftKey }: KeyboardEvent) =>
  key === ' ' ? (shiftKey ? 'PageUp' : 'PageDown') : key

/**
 * The 1-based row at a virtual offset, for the "row N of M" hint during a scrollbar drag.
 * shortcut: assumes rows of one size; with measured rows, use the virtualizer's
 * `getVirtualItemForOffset` instead.
 */
export const rowAt = (virtualOffset: number, count: number, totalSize: number): number =>
  count === 0 ? 0 : Math.min(count, Math.floor(virtualOffset / (totalSize / count)) + 1)

/**
 * Move wheel and key input in virtual space while the list is scaled. Without this, one wheel
 * step of 100 px moves the list by 100 px times the ratio. Below the cap the browser keeps
 * the input. Returns a function that removes the listeners.
 */
export function bindScaledInput(element: HTMLElement, scroll: ScaledScroll): () => void {
  const move = (delta: number, event: Event) => {
    if (!scroll.scaled) return
    const { virtualOffset, realOffset } = scroll
    const real = scroll.scrollBy(delta)
    // At an end there is no more to scroll: the browser can scroll the page. A list that became
    // shorter can end at the same virtual offset, but at a different real one.
    if (scroll.virtualOffset === virtualOffset && Math.abs(real - realOffset) < 1) return
    event.preventDefault()
    element.scrollTop = real
  }
  const onWheel = (event: WheelEvent) => {
    // ctrl+wheel is zoom, and a sideways wheel is for the columns: the browser keeps both.
    if (event.ctrlKey || event.deltaY === 0) return
    move(wheelDelta(event, scroll.size.viewportSize), event)
    // `preventDefault` also stopped the sideways part of a diagonal wheel: apply it here.
    if (event.defaultPrevented && event.deltaX !== 0) element.scrollLeft += event.deltaX
  }
  const onKey = (event: KeyboardEvent) => {
    // A key with a modifier is a shortcut of the browser or the app.
    if (event.target !== element || event.ctrlKey || event.altKey || event.metaKey) return
    const delta = keyDelta(pageKey(event), scroll.size.viewportSize)
    if (delta !== null) move(delta, event)
  }
  // A scroll that this layer did not write (a scrollbar drag) moves the virtual offset.
  const onScroll = () => scroll.onScroll(element.scrollTop)
  // `passive: false`, so `preventDefault` stops the browser's own scroll.
  element.addEventListener('wheel', onWheel, { passive: false })
  element.addEventListener('keydown', onKey)
  element.addEventListener('scroll', onScroll, { passive: true })
  return () => {
    element.removeEventListener('scroll', onScroll)
    element.removeEventListener('wheel', onWheel)
    element.removeEventListener('keydown', onKey)
  }
}
