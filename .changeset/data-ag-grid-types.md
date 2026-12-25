---
'@ember-lattice/data-ag-grid': patch
---

`toAgGridRequest` with no allow-list takes the filter type of a range from its values, and the filter type of a column of numbers from its first condition that has a value. Before, `between` on numbers and a column of numbers that started with `blank` got the type `text`.

`fromLoadSuccess` takes the longest value column that a pivot field ends with. Before, `west_base_salary` could give the value `salary` and the key `west_base`.
