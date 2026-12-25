// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  SAFE_MAX,
  ScaledScroll,
  bindScaledInput,
  keyDelta,
  rowAt,
  scrollRatio,
  sizerSize,
  toRealOffset,
  toVirtualOffset,
  wheelDelta,
} from '../src/scaled-scroll'

// Spike S3: above SAFE_MAX the sizer stays at SAFE_MAX and offsets map with a ratio.
const VIEWPORT = 800
const size = (count: number, rowSize: number) => ({
  totalSize: count * rowSize,
  viewportSize: VIEWPORT,
})
// Browsers keep `scrollTop` as whole (or near-whole) pixels.
const browser = (real: number) => Math.round(real)

const bigList = fc.record({
  count: fc.integer({ min: 1, max: 5_000_000 }),
  rowSize: fc.integer({ min: 20, max: 60 }),
})

describe('scaled scroll mapping', () => {
  it('is the identity below SAFE_MAX', () => {
    const s = size(100_000, 32) // 3.2M px
    expect(scrollRatio(s)).toBe(1)
    expect(sizerSize(s)).toBe(3_200_000)
    expect(toRealOffset(12_345, s)).toBe(12_345)
    expect(toVirtualOffset(12_345, s)).toBe(12_345)
  })

  it('caps the sizer at SAFE_MAX above it', () => {
    const s = size(1_000_000, 32) // 32M px
    expect(sizerSize(s)).toBe(SAFE_MAX)
    expect(scrollRatio(s)).toBeCloseTo((32_000_000 - VIEWPORT) / (SAFE_MAX - VIEWPORT))
  })

  it('maps offset 0 and the end exactly', () => {
    fc.assert(
      fc.property(bigList, ({ count, rowSize }) => {
        const s = size(count, rowSize)
        const virtualMax = Math.max(s.totalSize - VIEWPORT, 0)
        const realMax = Math.max(sizerSize(s) - VIEWPORT, 0)
        expect(toRealOffset(0, s)).toBe(0)
        expect(toVirtualOffset(0, s)).toBe(0)
        expect(toRealOffset(virtualMax, s)).toBe(realMax)
        expect(toVirtualOffset(realMax, s)).toBe(virtualMax)
      }),
    )
  })

  it('is monotonic', () => {
    fc.assert(
      fc.property(
        bigList,
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        ({ count, rowSize }, a, b) => {
          const s = size(count, rowSize)
          const [lo, hi] = a <= b ? [a, b] : [b, a]
          const max = Math.max(s.totalSize - VIEWPORT, 0)
          expect(browser(toRealOffset(lo * max, s))).toBeLessThanOrEqual(
            browser(toRealOffset(hi * max, s)),
          )
          const realMax = Math.max(sizerSize(s) - VIEWPORT, 0)
          expect(toVirtualOffset(lo * realMax, s)).toBeLessThanOrEqual(
            toVirtualOffset(hi * realMax, s),
          )
        },
      ),
    )
  })

  it('round-trips through a whole-pixel scrollTop within 1 row', () => {
    fc.assert(
      fc.property(bigList, fc.double({ min: 0, max: 1, noNaN: true }), ({ count, rowSize }, at) => {
        const s = size(count, rowSize)
        const virtual = at * Math.max(s.totalSize - VIEWPORT, 0)
        const back = toVirtualOffset(browser(toRealOffset(virtual, s)), s)
        expect(Math.abs(back - virtual)).toBeLessThan(rowSize)
      }),
    )
  })
})

describe('ScaledScroll', () => {
  const huge = () => new ScaledScroll(size(100_000_000, 32)) // 3.2B px, ratio ~320

  it('keeps its own virtual offset exactly, whatever the ratio', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), at => {
        const scroll = huge()
        const target = Math.round(at * (3_200_000_000 - VIEWPORT))
        const real = scroll.scrollTo(target)
        // The browser reports back the value that was written.
        expect(scroll.onScroll(browser(real))).toBe(target)
      }),
    )
  })

  it('moves one wheel delta of N by exactly N virtual px', () => {
    const scroll = huge()
    scroll.scrollTo(1_000_000)
    scroll.onScroll(browser(scroll.scrollBy(100)))
    expect(scroll.virtualOffset).toBe(1_000_100)
  })

  it('does not drift over many small steps', () => {
    const scroll = huge()
    for (let i = 0; i < 1000; i++) scroll.onScroll(browser(scroll.scrollBy(3)))
    expect(scroll.virtualOffset).toBe(3000)
  })

  it('maps an external scroll (a scrollbar drag) with the ratio', () => {
    const scroll = huge()
    scroll.scrollTo(0)
    const realMax = SAFE_MAX - VIEWPORT
    expect(scroll.onScroll(realMax)).toBe(3_200_000_000 - VIEWPORT)
    expect(scroll.onScroll(realMax / 2)).toBeCloseTo((3_200_000_000 - VIEWPORT) / 2, 0)
  })

  it('clamps to the scroll range', () => {
    const scroll = huge()
    expect(scroll.scrollBy(-50)).toBe(0)
    expect(scroll.virtualOffset).toBe(0)
    scroll.scrollTo(Number.MAX_SAFE_INTEGER)
    expect(scroll.virtualOffset).toBe(3_200_000_000 - VIEWPORT)
  })

  it('gives the shift that puts the row at the virtual offset at the top of the viewport', () => {
    const scroll = huge()
    const real = browser(scroll.scrollTo(1_600_000_000))
    scroll.onScroll(real)
    const itemStart = 1_600_000_000
    expect(itemStart + scroll.shift).toBe(real)
  })
})

describe('input in virtual space', () => {
  it('normalizes wheel deltas in pixels, lines and pages', () => {
    expect(wheelDelta({ deltaY: 120, deltaMode: 0 }, VIEWPORT)).toBe(120)
    expect(wheelDelta({ deltaY: 3, deltaMode: 1 }, VIEWPORT)).toBe(48)
    expect(wheelDelta({ deltaY: 1, deltaMode: 2 }, VIEWPORT)).toBe(VIEWPORT)
  })

  it('maps keys to virtual deltas', () => {
    expect(keyDelta('ArrowDown', VIEWPORT)).toBe(40)
    expect(keyDelta('ArrowUp', VIEWPORT)).toBe(-40)
    expect(keyDelta('PageDown', VIEWPORT)).toBe(VIEWPORT)
    expect(keyDelta('PageUp', VIEWPORT)).toBe(-VIEWPORT)
    expect(keyDelta('End', VIEWPORT)).toBe(Infinity)
    expect(keyDelta('Home', VIEWPORT)).toBe(-Infinity)
    expect(keyDelta('a', VIEWPORT)).toBeNull()
  })

  it('gives the "row N of M" value for the drag hint', () => {
    expect(rowAt(0, 1_000_000, 32_000_000)).toBe(1)
    expect(rowAt(32 * 500, 1_000_000, 32_000_000)).toBe(501)
    expect(rowAt(32_000_000, 1_000_000, 32_000_000)).toBe(1_000_000)
  })

  it('moves a wheel step by its pixels in virtual space, not by the ratio', () => {
    const el = document.createElement('div')
    let top = 0
    Object.defineProperty(el, 'scrollTop', {
      get: () => top,
      set: (v: number) => (top = Math.round(v)),
    })
    const scroll = new ScaledScroll(size(100_000_000, 32))
    const unbind = bindScaledInput(el, scroll)

    const wheel = new WheelEvent('wheel', { deltaY: 100, deltaMode: 0, cancelable: true })
    el.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(true)
    expect(scroll.virtualOffset).toBe(100)
    expect(el.scrollTop).toBe(Math.round(toRealOffset(100, scroll.size)))

    const key = new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true })
    el.dispatchEvent(key)
    expect(key.defaultPrevented).toBe(true)
    expect(scroll.virtualOffset).toBe(100 + VIEWPORT)

    unbind()
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }))
    expect(scroll.virtualOffset).toBe(100 + VIEWPORT)
  })

  const scaledElement = () => {
    const el = document.createElement('div')
    let top = 0
    Object.defineProperty(el, 'scrollTop', {
      get: () => top,
      set: (v: number) => (top = Math.round(v)),
    })
    const scroll = new ScaledScroll(size(100_000_000, 32))
    bindScaledInput(el, scroll)
    return { el, scroll }
  }

  it('starts the next wheel step from where a scrollbar drag stopped', () => {
    const { el, scroll } = scaledElement()
    el.scrollTop = 5_000_000 // the drag: the browser writes scrollTop
    el.dispatchEvent(new Event('scroll'))
    const dragged = toVirtualOffset(5_000_000, scroll.size)
    expect(scroll.virtualOffset).toBe(dragged)
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }))
    expect(scroll.virtualOffset).toBe(dragged + 100)
  })

  it('leaves horizontal and ctrl+wheel (zoom) input to the browser', () => {
    const { el, scroll } = scaledElement()
    const sideways = new WheelEvent('wheel', { deltaX: 50, deltaY: 0, cancelable: true })
    el.dispatchEvent(sideways)
    expect(sideways.defaultPrevented).toBe(false)
    const zoom = new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, cancelable: true })
    el.dispatchEvent(zoom)
    expect(zoom.defaultPrevented).toBe(false)
    expect(scroll.virtualOffset).toBe(0)
  })

  it('leaves input to the browser below SAFE_MAX', () => {
    const el = document.createElement('div')
    const scroll = new ScaledScroll(size(1000, 32))
    bindScaledInput(el, scroll)
    const wheel = new WheelEvent('wheel', { deltaY: 100, cancelable: true })
    el.dispatchEvent(wheel)
    expect(wheel.defaultPrevented).toBe(false)
  })

  const press = (el: HTMLElement, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { cancelable: true, ...init })
    el.dispatchEvent(event)
    return event.defaultPrevented
  }

  it('moves by one page for Space, and back for Shift+Space', () => {
    const { el, scroll } = scaledElement()
    expect(press(el, { key: ' ' })).toBe(true)
    expect(scroll.virtualOffset).toBe(VIEWPORT)
    expect(press(el, { key: ' ', shiftKey: true })).toBe(true)
    expect(scroll.virtualOffset).toBe(0)
  })

  it('leaves a key with Ctrl, Alt or Meta to the browser', () => {
    const { el, scroll } = scaledElement()
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey']) {
      expect(press(el, { key: 'ArrowDown', [modifier]: true })).toBe(false)
    }
    expect(scroll.virtualOffset).toBe(0)
  })

  it('leaves the wheel to the browser at an end, so the page scrolls', () => {
    const { el, scroll } = scaledElement()
    const wheel = (deltaY: number) => {
      const event = new WheelEvent('wheel', { deltaY, cancelable: true })
      el.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(wheel(-100)).toBe(false)
    expect(wheel(100)).toBe(true)
    press(el, { key: 'End' })
    const end = scroll.virtualOffset
    expect(wheel(100)).toBe(false)
    expect(scroll.virtualOffset).toBe(end)
    expect(wheel(-100)).toBe(true)
  })

  it('writes the scroll position when the end of a shorter list is where the reader is', () => {
    const { el, scroll } = scaledElement()
    el.scrollTop = scroll.scrollTo(50_000_000)
    // The list becomes shorter, and its end is at the position of the reader.
    scroll.size = { ...scroll.size, totalSize: 50_000_000 + VIEWPORT }
    press(el, { key: 'ArrowDown' })
    expect(scroll.virtualOffset).toBe(50_000_000)
    expect(el.scrollTop).toBe(Math.round(scroll.realOffset))
  })
})
