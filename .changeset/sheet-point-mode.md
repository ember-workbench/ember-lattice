---
'@ember-lattice/sheet': minor
'@ember-lattice/ember': minor
'@ember-lattice/theme': minor
'@ember-lattice/core': minor
'@ember-lattice/test-support': minor
---

`LatticeSheet`: build a formula with the mouse. This works in a cell and in the formula bar. While the formula is open, a click on a cell adds its reference, and a drag adds a range. Before, a click saved the formula that was not complete, or lost the text of the bar. Each reference has a color in the text and on its cells. The formula bar has a cancel button, an accept button and a function menu, and the cell editor has the function list. The save adds the closing brackets that are missing.

- `LatticeGrid` has a pointing hook, `@pointing` (`GridPointing`). A press goes to the hook before the grid saves an edit.
- The text of the formula bar saves in its own cell when the focus leaves the bar. A bar with no typed text takes the change of another user.
- The function list opens only after the user types.
- With no `@editing`, the formula bar is read-only, as the README says. Before, the user could type in it and Enter saved the text.
- The signature of a function does not move the grid.
- The cell editor of a sheet has the role `combobox`, for its function list. Before, it was a `textbox`.
- `SheetHarness` has `point`, `pointRange`, `insertFunction`, `refAt`, `refsInField`, and the buttons of the bar.
- With `@collab`, the sheet sends the lock of a cell after the render. Before, an app that shows the presence stopped in development when a user opened a cell editor.
