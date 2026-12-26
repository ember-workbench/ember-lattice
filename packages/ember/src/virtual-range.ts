import type { VirtualizerState } from '@ember-lattice/virtual'

type ViewRange = VirtualizerState['virtualizer']['range']

/** True for an index out of the range in view and its overscan, `reach` items on each side. */
export const isOutside = (index: number, range: ViewRange, reach: number) =>
  range !== null && (index < range.startIndex - reach || index > range.endIndex + reach)
