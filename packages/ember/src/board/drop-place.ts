// The geometry of the drop place of a LatticeBoard drag, in client px: the place of a pointer
// between the cards of a lane.

/** Where a card goes in a lane: the index, and the top of the place in client px. */
export interface LanePlace {
  index: number
  at: number
}

/** The boxes of a lane: the lane, the view of its scroller, and the element with its cards. */
export function laneBoxes(lane: HTMLElement) {
  const box = lane.getBoundingClientRect()
  const view = lane.querySelector('.lt-list-scroller')?.getBoundingClientRect() ?? box
  const sizer = lane.querySelector('.lt-list-sizer')?.getBoundingClientRect() ?? view
  return { box, view, sizer }
}

/** True when a point is over the column of a lane, and in its swimlane row when it has one. */
export function isOver(lane: HTMLElement, x: number, y: number, swimlaned: boolean): boolean {
  const box = lane.getBoundingClientRect()
  if (x < box.left || x >= box.right) return false
  // With swimlanes, the pointer must also be in the row (its title, or its cells).
  const row = swimlaned ? lane.closest('.lt-board-swimlane')?.getBoundingClientRect() : undefined
  return row === undefined || (y >= row.top && y < row.bottom)
}

const indexOf = (option: HTMLElement) => Number(option.dataset['index'])

/** The first option whose middle is below `y`, or undefined. */
const optionBelow = (options: ReadonlyArray<HTMLElement>, y: number) =>
  options.find(el => {
    const box = el.getBoundingClientRect()
    return box.top + box.height / 2 > y
  })

/** The index of the place before the option below `y`, or after the last option. */
export function indexAt(options: ReadonlyArray<HTMLElement>, y: number): number {
  const next = optionBelow(options, y)
  if (next !== undefined) return indexOf(next)
  const last = options.at(-1)
  return last === undefined ? 0 : indexOf(last) + 1
}

/** The place of the drop line. `source` is the index of the dragged card in this lane, or none. */
export function lineAt(
  options: ReadonlyArray<HTMLElement>,
  y: number,
  empty: number,
  source = Infinity,
): LanePlace {
  const next = optionBelow(options, y)
  const last = options.at(-1)
  let place = { index: 0, at: empty }
  if (next) place = { index: indexOf(next), at: next.getBoundingClientRect().top }
  else if (last) place = { index: indexOf(last) + 1, at: last.getBoundingClientRect().bottom }
  // The index after the card leaves its own lane.
  return source < place.index ? { ...place, index: place.index - 1 } : place
}

/** The gap that shows now in a lane. */
export interface OpenGap {
  /** The index of the dragged card in this lane, or none. */
  source: number | undefined
  /** The index of the gap in this lane, or none. The cards at and after it are one card lower. */
  open: number | undefined
  /** The height of the dragged card in its lane, in client px. */
  size: number
}

/** The place of the gap, from the places that the cards have with no gap and no dragged card. */
export function gapAt(
  options: ReadonlyArray<HTMLElement>,
  y: number,
  empty: number,
  { source = Infinity, open = Infinity, size }: OpenGap,
): LanePlace {
  let place = { index: 0, at: empty }
  for (const el of options) {
    const box = el.getBoundingClientRect()
    const after = indexOf(el) > source
    const index = indexOf(el) - (after ? 1 : 0)
    const top = box.top - (after ? size : 0)
    // The card passes its place to the dragged card when the probe is below its middle.
    if (top + (index >= open ? size : 0) + box.height / 2 > y) return { index, at: top }
    place = { index: index + 1, at: top + box.height }
  }
  return place
}
