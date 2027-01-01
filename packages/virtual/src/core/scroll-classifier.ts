// Ported from TanStack Virtual (MIT, Copyright (c) 2021-present Tanner Linsley), packages/virtual-core/src/scroll-classifier.ts @ 3.19.16.
import { approxEqual } from './utils.ts'

// Why a scroll event arrived, decided from the virtualizer's state as it was
// before the event, before the scroll handler mutates anything. The first
// match in this order wins:
//   spurious         Safari/Firefox re-emit at the position we hold, nothing
//                    pending
//   readBack         our last write reporting back (within 1.5px of its
//                    target)
//   clampedReadBack  our last non-smooth write, clamped at the element's
//                    current max or at a smaller max the layout passed
//                    through since the write
//   clampedEcho      a compensation write the browser clamped (#1258)
//                    reporting at the max seen at write time
//   restEcho         our own write reported again at rest, where the last
//                    scroll event reported it
//   external         anything else: the user, a fling, a smooth animation
//                    frame
export type ScrollEventKind =
  'spurious' | 'readBack' | 'clampedReadBack' | 'clampedEcho' | 'restEcho' | 'external'

export interface ScrollEventInput {
  // The reported position in layout coordinates (the element's offset plus
  // the held correction and a pending prepend anchor's delta).
  offset: number
  isScrolling: boolean
  // The element's own scroll max, read only while scrolling (null otherwise
  // or where it cannot be read).
  elementMax: number | null
  // How far the element sits behind the layout while a correction is held.
  holdOffset: number
  // The layout position the virtualizer holds.
  scrollOffset: number | null
  // Our last write to the element, until a scroll event reports it, with
  // the scroll maxima below its target the element had since (see
  // `lowMaxes` on `pendingWrite` in the virtualizer).
  pendingWrite: {
    target: number
    smooth: boolean
    lowMaxes?: Array<number>
  } | null
  // The element's max when a clamped compensation write was made (#1258),
  // or null when none is pending.
  clampedMaxAtWrite: number | null
  // Where the last scroll event reported our own write (read back, clamped
  // or echoed), until a report anywhere else.
  ownWriteAt: number | null
}

// Lattice: within the 1.5px that a browser can round a write by.
const isNear = (offset: number, at: number) => Math.abs(offset - at) < 1.5

// Lattice: whether a report is our non-smooth write, clamped. `max` is the element's max in
// layout coordinates.
function isClampedWrite(
  offset: number,
  write: { target: number; lowMaxes?: Array<number> },
  max: number | null,
): boolean {
  // A non-smooth write past the element's max reads back at the max: ours,
  // clamped because the sizer shrank between the write and the report (rows
  // above the target measured smaller in a same-task render, #1310). The
  // element is where it says. A finger that drags to the max while such a
  // write is pending (iOS ignored it) is read the same way; the command then
  // retires at the next frame, its target clamped to the same max.
  if (max !== null && write.target > max + 0.5 && isNear(offset, max)) return true
  // The same, clamped to a smaller max than the element's current one: the
  // sizer shrank below the target after the write (rows measured smaller,
  // a count change) and the browser clamped there, then it grew back, all
  // before the report. The clamp lands on one of those maxima; a position
  // between them is not one.
  return write.lowMaxes?.some(low => isNear(offset, low)) ?? false
}

// Lattice: an event that is not the first report of a pending write.
function classifyReport({
  offset,
  isScrolling,
  clampedMaxAtWrite,
  ownWriteAt,
}: ScrollEventInput): ScrollEventKind {
  if (clampedMaxAtWrite !== null && isNear(offset, clampedMaxAtWrite)) {
    return 'clampedEcho'
  }
  // A write is reported again when the element comes to rest: `scrollend`
  // follows its scroll event in the same frame's scroll steps, before
  // reconcile; the fallback follows it after `isScrollingResetDelay`.
  // Nothing has moved the element in between.
  if (!isScrolling && ownWriteAt !== null && isNear(offset, ownWriteAt)) {
    return 'restEcho'
  }
  return 'external'
}

// Lattice: whether an event reports the pending write, or null.
function classifyWrite(event: ScrollEventInput): ScrollEventKind | null {
  const { offset, elementMax, holdOffset, pendingWrite } = event
  if (pendingWrite === null) return null
  if (isNear(offset, pendingWrite.target)) return 'readBack'
  const max = elementMax === null ? null : elementMax + holdOffset
  const clamped = !pendingWrite.smooth && isClampedWrite(offset, pendingWrite, max)
  return clamped ? 'clampedReadBack' : null
}

export function classifyScrollEvent(event: ScrollEventInput): ScrollEventKind {
  // A scroll event that reports movement but lands on the offset we already
  // hold — and isn't a self-write read-back — is a spurious no-op re-emit
  // that Safari/Firefox fire after a re-render's layout (Chrome doesn't).
  // Treating it as scrolling re-arms `isScrolling`, which forces a render
  // that triggers another such event: an infinite re-render loop.
  if (event.isScrolling && event.pendingWrite === null && event.offset === event.scrollOffset) {
    return 'spurious'
  }
  return classifyWrite(event) ?? classifyReport(event)
}

// Where an in-flight scroll command is in its lifecycle, which decides how
// its scroll events and measurements are read:
//   queued           the first write waits for the momentum tail to close
//                    (iOS 27, see `_startScroll`). Nothing has been written:
//                    the fling's scroll events do not retire the command, a
//                    drag does, and reconcile only keeps the safety valve
//   smooth           a smooth animation is travelling to the target
//   smoothLanded     a smooth scroll is at its target, waiting to retire
//   smoothFinishing  a smooth scroll switched to instant writes for the
//                    final approach; its animation can still report positions
//   instant          instant writes
export type ScrollPhase = 'queued' | 'smooth' | 'smoothLanded' | 'smoothFinishing' | 'instant'

// The smooth animation may still be reporting positions, so a scroll event
// that isn't the read-back of our own write may not be the user.
const isAnimating = (phase: ScrollPhase) => phase === 'smooth' || phase === 'smoothFinishing'

export interface RetireInput {
  kind: ScrollEventKind
  // The reported position in layout coordinates, as classified.
  offset: number
  // The in-flight scroll command, or null.
  command: {
    index: number | null
    phase: ScrollPhase
    lastTargetOffset: number
  } | null
  // The command's target recomputed against the current layout. Called
  // only once every cheaper clause has passed, and at most once.
  target: () => number
}

// Lattice: the kinds that say nothing of where the user wants to be. Our own write, clamped
// (`clampedReadBack`, #1310), is one of them: the command is not retired by it, and reconcile
// retargets below the new max.
const isNotAMove = (kind: ScrollEventKind) =>
  kind === 'spurious' || kind === 'readBack' || kind === 'clampedReadBack'

// Lattice: whether an external scroll can take over from a command in this phase.
// Nothing has been written for a command waiting for the tail; these
// are the fling's events.
// A non-smooth write lands at once, so any other scroll event is the
// user's, even before reconcile saw the target reached (the target may
// keep moving, or iOS ignored the write under a finger). A write the
// browser clamped because the sizer hasn't grown yet reads back at the
// max, which is also where the fresh target clamps, so the check of the
// target keeps it reconciling (#1294). While a smooth scroll's animation may
// still report, its events look like a user's, so it yields only once it
// has landed.
const canYield = (phase: ScrollPhase) => phase !== 'queued' && !isAnimating(phase)

// Whether a scroll event that is not the read-back of our own write retires
// the in-flight index command: an external scroll moved away from its
// target, or our own write left the element where reconcile will not move
// it. Our own measurement updates (including clamped writes) still need to
// reconcile.
export function externalRetiresCommand({ kind, offset, command, target }: RetireInput): boolean {
  if (isNotAMove(kind) || command?.index == null || !canYield(command.phase)) return false
  if (approxEqual(offset, command.lastTargetOffset)) return false
  const freshTarget = target()
  if (approxEqual(offset, freshTarget)) return false
  // Our own write reported again at rest (`restEcho`): nothing else has
  // moved the element, but reconcile writes only a target that moved. Once
  // the target has moved since the command wrote it, reconcile lands the
  // command there (with `scrollend`, a correction's echo arrives before
  // reconcile has run on the measurements behind it); while it has not,
  // nothing will bring the element back, and the command ends here.
  if (kind === 'restEcho') return freshTarget === command.lastTargetOffset
  // A compensation write's clamped echo (#1258) keeps the command. The
  // order is deliberate, not tidiness: this clause stays after `target()`
  // (and `clampedReadBack` before it) because `target()` can rebuild the
  // measurements, so it must run for exactly the events it always did.
  return kind !== 'clampedEcho'
}

// A scroll position reported at a time, in the element's own coordinates.
export interface ScrollSample {
  t: number
  offset: number
}

const FLING_WINDOW_MS = 40

// Lattice: the index of the last sample at least one window before the sample at `end`, or -1.
function windowStart(samples: ReadonlyArray<ScrollSample>, end: number): number {
  let i = end - 1
  while (i >= 0 && samples[end]!.t - samples[i]!.t < FLING_WINDOW_MS) i--
  return i
}

// Lattice: the speed between two samples in px/ms, or null when one is missing.
function speed(samples: ReadonlyArray<ScrollSample>, from: number, to: number): number | null {
  const a = samples[from]
  const b = samples[to]
  return a && b ? (b.offset - a.offset) / (b.t - a.t) : null
}

// Whether the scroll sped up: a finger flicked again or dragged on during a
// fling. iOS fires no touch events for a touch that lands on a fling
// (#1307), so this, and a turn against the fling, is all that shows it.
// Momentum only slows down. Scroll events arrive 7–26ms apart and some
// carry two frames, so one event can read 2–3× faster than its neighbours;
// the speed is taken over the last 40ms and compared with the 40ms before.
// On an iPhone (27.0.1) the flicks read 2.4–6× faster than the window before
// and at least 1.5px/ms more, momentum alone at most 1.7× (#1307).
export function flingSpedUp(samples: ReadonlyArray<ScrollSample>): boolean {
  const mid = windowStart(samples, samples.length - 1)
  const recent = speed(samples, mid, samples.length - 1)
  const before = speed(samples, windowStart(samples, mid), mid)
  if (recent === null || before === null) return false
  return (
    recent * before >= 0 &&
    Math.abs(recent) >= 2 * Math.abs(before) &&
    Math.abs(recent) - Math.abs(before) >= 0.8
  )
}

// Whether a fling that sent its last scroll event was still going at
// 0.05px/ms or more over its last 40ms: a finger caught it. A fling that
// ends on its own fades to at most 0.015px/ms first; taps stopped one at
// 0.21–1.43px/ms (iPhones on 27.0.1, #1307). The finger stays down with no
// touch events, and iOS undoes a write made under it. A tap in the last
// pixels of a fling reads as its end.
export function flingCaught(samples: ReadonlyArray<ScrollSample>): boolean {
  const last = samples.length - 1
  const at = speed(samples, windowStart(samples, last), last)
  return at !== null && Math.abs(at) >= 0.05
}
