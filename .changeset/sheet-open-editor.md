---
'@ember-lattice/sheet': patch
---

- `LatticeSheet`: the text of an open editor stays in its own sheet. A press outside the grid (a tab, "Add sheet", the formula bar, a control of the page) and a focus that goes there save the editor. Before, the editor stayed open over the other sheet.
- With `@collab`, a remote change reads the sheet of the open editor. Before, after a switch of the tab, the editor could take the value of the other sheet, and Enter wrote it into the first sheet.
- A user removes a sheet while another user has an editor open there: this gives no error in the session.
