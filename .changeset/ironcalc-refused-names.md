---
'@ember-lattice/formula-ironcalc': patch
---

- A doc loads when IronCalc refuses one of its names, for example `=Data!$A$2`, or a ref with a space before it whose row is gone. A formula with the name gives `#NAME?`. Before, `load` failed, and the doc could not open again.
