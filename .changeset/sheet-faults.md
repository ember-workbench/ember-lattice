---
'@ember-lattice/sheet': patch
---

- A General number with ten digits or more keeps the zeros at its end. Before, 1234567890 showed as 123456789.
- The cell editor, a fill and `replace` keep all the digits of a number. Before, an edit with no change cut 123456789012 to 123457000000, and in a locale with a decimal comma it made 1.5 a text.
- A number in a cell with the format `@` shows, and `[m]` gives the right minute.
- `LatticeSheet` shows the new workbook when `@workbook` changes.
- When another user removes the open sheet, the first sheet shows. Before, the render threw.
- An undo or a redo after a switch to another sheet goes to the sheet of the edit.
- Remote ops on a row that goes in the same message do not throw.
- A list validation takes the options `TRUE`, `FALSE` and `1.0`.
- `replace` does nothing for an empty query, puts a replacement such as `$$` in as it is, and does not write a cell with no match.
- The formula of a conditional format or a validation follows a delete of rows or columns, and a formula rule runs again when a cell that it reads changes. A color scale works on a range of more than 125,000 cells.
- A new style does not take the ID of a style of the doc.
