---
'@ember-lattice/editing': patch
---

- The control of a money, a decimal or a percent value shows the decimal sign of the locale (`1234,5` in German), and it reads the text in that locale. Before, it showed `1234.5`, and a browser in German read `1234.6` as `12346`.
- `RichSelect`: a search that ends after the editor closed changes no value. Before, it could write into the next edit.
- A batch save that fails keeps a newer staged value of the same cell.
- A paste or a fill that saved in part keeps an undo step for the saved cells.
- A second Enter while an async schema validates does nothing. Before, it threw an error.
- The fill handle: `A2`, `A1` goes on with `A0`, `A1`, and a text with a number of more than 15 digits repeats. Text that is an amount goes below zero: `2`, `1`, `0`, `-1`, and `$1`, `$0`, `$-1`.
- The control of a money, a decimal or a percent value keeps the text as the user types it.
