---
'@ember-lattice/collab': patch
---

- `undo` and `redo` go on to the change before when the last change has no effect, for example when another user deleted its row. Before, the call did nothing.
- The undo of a new name such as `valueOf` removes the name.
