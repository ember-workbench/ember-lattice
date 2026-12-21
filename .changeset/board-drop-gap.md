---
'@ember-lattice/ember': minor
'@ember-lattice/theme': minor
'@ember-lattice/test-support': minor
---

Add `@dropPlace='gap'` and the state hooks of a drag to `LatticeBoard` (ADR 0036).

- `@ember-lattice/ember`: `LatticeBoard` gets `@dropPlace` (`'line'` or `'gap'`, default `'line'`). With `'gap'`, during a pointer drag the source card leaves the flow of its lane. The cards move with an inline `transform` to open a gap of the height of the dragged card. `.lt-board-drop-slot` is at the gap. The default does not change: the board shows the drop line.
- `@ember-lattice/ember`: state hooks for the motion of an app, with the line and with the gap. `data-drag-phase` on the board, `data-lifted`, `data-dropping` and `--lt-board-drag-tilt` on the preview, `data-drop-target` on the lane of the drop place, and `data-landed` on the dropped card for 600 ms. On pointerup the board sets `data-dropping` on the preview. The board waits only when `data-dropping` adds a transition on `transform`: the preview has no such transition before the attribute, and it has one after. Then the board moves the preview to the drop place and calls `@onMove` after the `transitionend` of the preview. In all other conditions it calls `@onMove` at once, in the task of the pointerup, as before. This is so with no transition on the preview, with `prefers-reduced-motion`, and with a transition that the preview has in all its states (for example `.lt-board-drag-preview { transition: all 150ms }`). So the default does not change for an app that has such a rule. When a card lands again while it has `data-landed`, the board removes the attribute and adds it again in the next frame. Lattice sets no transition.
- `@ember-lattice/ember`: with `'gap'`, the slot and the put-down point stay in the view of the lane scroller, as the drop line does.
- `@ember-lattice/theme`: the structural styles of the slot and of the gap mode, and a default look of the slot. No motion. Only the list of the lane itself gets the room of the gap (`--lt-board-gap`). The theme resets `--lt-board-gap` on `.lt-board-card`, so a list or a board in a card does not change.
- `@ember-lattice/test-support`: `BoardHarness.moveDrag`, `dropPlace`, `dragPhase`, `previewState`, `dragTilt`, `dropTarget`, `dropSlot`, `dragSource`, `landedCard` and `cardShift`.
