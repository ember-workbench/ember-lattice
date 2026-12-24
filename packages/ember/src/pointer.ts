// The parts of a pointer drag that the surfaces share.

/** What a drag does for the moves and the end of its pointer. */
export interface PointerHandlers {
  move?: (event: PointerEvent) => void
  /** `pointerup` or `pointercancel`. The drag then gets no more events. */
  end: (event: PointerEvent) => void
}

/** Follows one pointer on the page until it goes up or is canceled. */
export function followPointer(doc: Document, pointerId: number, { move, end }: PointerHandlers) {
  const onMove = (event: PointerEvent) => {
    if (event.pointerId === pointerId) move?.(event)
  }
  const onEnd = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return
    doc.removeEventListener('pointermove', onMove)
    doc.removeEventListener('pointerup', onEnd)
    doc.removeEventListener('pointercancel', onEnd)
    end(event)
  }
  if (move) doc.addEventListener('pointermove', onMove)
  doc.addEventListener('pointerup', onEnd)
  doc.addEventListener('pointercancel', onEnd)
}

/** Sends the events of a pointer to an element, also when the pointer leaves it. */
export function capturePointer(el: HTMLElement, pointerId: number) {
  try {
    el.setPointerCapture(pointerId)
  } catch {
    // An event that a test makes has no pointer to capture.
  }
}

export function releasePointer(el: HTMLElement, pointerId: number) {
  try {
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId)
  } catch {
    // As above.
  }
}
