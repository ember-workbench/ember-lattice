---
'@ember-lattice/ember': minor
'@ember-lattice/theme': minor
'@ember-lattice/test-support': minor
---

Add `@dropPlace='gap'` and the state hooks of a drag to `LatticeBoard` (ADR 0036).

- `@ember-lattice/ember`: `LatticeBoard` gets `@dropPlace` (`'line'` or `'gap'`, default `'line'`). With `'gap'`, during a pointer drag the source card leaves the flow of its lane. The cards move with an inline `transform` to open a gap of the height of the dragged card. `.lt-board-drop-slot` is at the gap. The default does not change: the board shows the drop line.
- `@ember-lattice/ember`: state hooks for the motion of an app, with the line and with the gap. `data-drag-phase` on the board, `data-lifted`, `data-dropping` and `--lt-board-drag-tilt` on the preview, `data-drop-target` on the lane of the drop place, and `data-landed` on the dropped card for 600 ms. On pointerup the board moves the preview to the drop place and calls `@onMove` after the `transitionend` of the preview. With no transition on the preview, or with `prefers-reduced-motion`, it calls `@onMove` at once. Lattice sets no transition.
- `@ember-lattice/theme`: the structural styles of the slot and of the gap mode. No motion.
- `@ember-lattice/test-support`: `BoardHarness.moveDrag`, `dropPlace`, `dragPhase`, `previewState`, `dragTilt`, `dropTarget`, `dropSlot`, `dragSource`, `landedCard` and `cardShift`.
