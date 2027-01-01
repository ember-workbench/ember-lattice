// Ported from TanStack Virtual (MIT, Copyright (c) 2021-present Tanner Linsley), packages/virtual-core/src/lazy-measurements.ts @ 3.19.16.
// Lazy materialization for the lanes===1 fast path. Backed by a
// Float64Array (stride 2: start, size, …); VirtualItems are constructed on
// first indexed read, replacing the stored key. Saves the per-item object
// allocation at large list counts where most items are never visible.

import type { VirtualItem } from './index.ts'

export function getMeasurementKey(item: VirtualItem | VirtualItem['key']): VirtualItem['key'] {
  return typeof item === 'object' ? item.key : item
}

// Lattice: the index that a property name is, or -1.
function indexOfProperty(prop: string, count: number): number {
  // Cheap digit-prefix sniff before number coerce.
  const c = prop.charCodeAt(0)
  if (c < 48 || c > 57) return -1
  const i = +prop
  return Number.isInteger(i) && i < count ? i : -1
}

// Lattice: the item at an index. The first read builds it.
function itemAt(
  cache: Array<VirtualItem | VirtualItem['key']>,
  flat: Float64Array,
  i: number,
): VirtualItem {
  const v = cache[i]!
  if (typeof v === 'object') return v
  const start = flat[i * 2]!
  const size = flat[i * 2 + 1]!
  return (cache[i] = { index: i, key: v, start, size, end: start + size, lane: 0 })
}

export function createLazyMeasurementsView(
  cache: Array<VirtualItem | VirtualItem['key']>,
  flat: Float64Array,
): Array<VirtualItem> {
  const count = cache.length
  return new Proxy(cache, {
    get(target, prop, receiver) {
      if (typeof prop === 'string') {
        const i = indexOfProperty(prop, count)
        if (i !== -1) return itemAt(target, flat, i)
        if (prop === 'length') return count
      }
      return Reflect.get(target, prop, receiver)
    },
  }) as Array<VirtualItem>
}
