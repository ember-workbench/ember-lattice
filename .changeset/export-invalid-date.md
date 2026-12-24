---
'@ember-lattice/export': patch
---

`fromTable` and `toXlsx` write an invalid `Date` as the text `Invalid Date`. Before, `fromTable` threw a `RangeError`, and `toXlsx` wrote `NaN` with a date format.

`toPdf` cuts a long title at the size that it draws the title. Before, a long title went past the right margin.
