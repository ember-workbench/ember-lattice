---
'@ember-lattice/formula-ironcalc': patch
---

- A delete of rows or columns works after a row, a column or a sheet with a range formula was deleted. Before, `apply` could fail with `no cell at row`.
- A delete moves the end of a range also when a row and a column have the same ID.
- `NaN` and `Infinity` in a cell give `#NUM!`. Before, `NaN` threw a `TypeError`.
- `createIronCalcEngine` fetches the WASM file again after a load that failed.
- `serveEngine` gives the error of an engine that cannot start to each call. Before, a Node worker ended, and the calls never settled.
- A doc loads after a delete of the row, the column or the sheet of a named range. Before, `load` failed, and the doc could not open again.
