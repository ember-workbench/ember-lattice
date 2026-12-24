// @vitest-environment jsdom
// Lattice (ADR 0030): the scroll of the user. `isUserScrolling` is true from a scroll that the
// user makes until the scroll ends. A scroll command and a size correction are not the user's.
// `hasScrollCommand` is true while a scroll command runs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Virtualizer, observeElementOffset } from '../src/core/index'

function setup() {
  const el = document.createElement('div')
  // jsdom has no layout, so `scrollTop` does not keep a value: store it.
  let top = 0
  Object.defineProperty(el, 'scrollTop', { get: () => top, set: (v: number) => (top = v) })
  Object.defineProperty(el, 'scrollHeight', { get: () => 50_000 })
  Object.defineProperty(el, 'clientHeight', { get: () => 200 })
  const report = () => el.dispatchEvent(new Event('scroll'))
  const onUserScrollChange = vi.fn()
  const virtualizer = new Virtualizer<HTMLDivElement, HTMLDivElement>({
    count: 1000,
    estimateSize: () => 50,
    overscan: 0,
    getScrollElement: () => el,
    // jsdom has no layout and no ResizeObserver: give the viewport size directly.
    observeElementRect: (_instance, cb) => {
      cb({ width: 400, height: 200 })
    },
    observeElementOffset,
    // A write moves the element at once, and the browser reports it with a scroll event.
    scrollToFn: (offset, { adjustments = 0 }) => {
      top = offset + adjustments
      report()
    },
    onUserScrollChange,
  })
  const unmount = virtualizer._didMount()
  virtualizer._willUpdate()
  /** The user moves the element: the virtualizer did not write this offset. */
  const userScroll = (offset: number) => {
    top = offset
    report()
  }
  return { virtualizer, userScroll, onUserScrollChange, unmount }
}

/** The scroll ends: the virtualizer resets `isScrolling` after `isScrollingResetDelay`. */
const scrollEnds = () => vi.advanceTimersByTime(200)

describe('the scroll of the user', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is false before a scroll', () => {
    const { virtualizer, unmount } = setup()
    expect(virtualizer.isUserScrolling).toBe(false)
    unmount()
  })

  it('is true from a scroll of the user until the scroll ends', () => {
    const { virtualizer, userScroll, unmount } = setup()
    userScroll(500)
    expect(virtualizer.isScrolling).toBe(true)
    expect(virtualizer.isUserScrolling).toBe(true)
    userScroll(900)
    expect(virtualizer.isUserScrolling).toBe(true)
    scrollEnds()
    expect(virtualizer.isScrolling).toBe(false)
    expect(virtualizer.isUserScrolling).toBe(false)
    unmount()
  })

  it('is false for the write of a scroll command', () => {
    const { virtualizer, unmount } = setup()
    virtualizer.scrollToIndex(300, { align: 'start' })
    expect(virtualizer.scrollOffset).toBe(15_000)
    expect(virtualizer.isScrolling).toBe(true)
    expect(virtualizer.isUserScrolling).toBe(false)
    unmount()
  })

  it('is false for a size correction of an item above the view', () => {
    const { virtualizer, unmount } = setup()
    virtualizer.scrollToOffset(5_000)
    scrollEnds()
    // The item 10 is above the view. It is 30 px larger than its estimate, so the virtualizer
    // writes the offset again to keep the view still.
    virtualizer.resizeItem(10, 80)
    expect(virtualizer.scrollOffset).toBe(5_030)
    expect(virtualizer.isUserScrolling).toBe(false)
    unmount()
  })

  it('calls onUserScrollChange when the user takes over while the element still scrolls', () => {
    const { virtualizer, userScroll, onUserScrollChange, unmount } = setup()
    virtualizer.scrollToIndex(300, { align: 'start' })
    expect(virtualizer.isScrolling).toBe(true)
    expect(onUserScrollChange).not.toHaveBeenCalled()
    // The same range, and the element still scrolls: only the owner of the scroll changes.
    userScroll(15_010)
    expect(onUserScrollChange.mock.calls.map(call => call[1])).toEqual([true])
    userScroll(15_020)
    scrollEnds()
    expect(onUserScrollChange.mock.calls.map(call => call[1])).toEqual([true, false])
    unmount()
  })

  it('is false after the element detaches', () => {
    const { virtualizer, userScroll, unmount } = setup()
    userScroll(500)
    unmount()
    expect(virtualizer.isUserScrolling).toBe(false)
  })
})

describe('the scroll command', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is there from scrollToIndex until the target is stable', () => {
    const { virtualizer, unmount } = setup()
    expect(virtualizer.hasScrollCommand).toBe(false)
    virtualizer.scrollToIndex(300, { align: 'start' })
    expect(virtualizer.hasScrollCommand).toBe(true)
    // The command stays for a few frames, until the measured target does not move.
    vi.advanceTimersByTime(200)
    expect(virtualizer.hasScrollCommand).toBe(false)
    expect(virtualizer.scrollOffset).toBe(15_000)
    unmount()
  })

  it('stops at a scroll of the user', () => {
    const { virtualizer, userScroll, unmount } = setup()
    virtualizer.scrollToIndex(300, { align: 'start' })
    userScroll(2_000)
    expect(virtualizer.hasScrollCommand).toBe(false)
    vi.advanceTimersByTime(200)
    expect(virtualizer.scrollOffset).toBe(2_000)
    unmount()
  })
})
