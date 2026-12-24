---
'@ember-lattice/core': patch
---

A pinned row that a filter removes from its group does not stop the table. "Select all" operates directly after a change of the grouping. The aggregation `last` gives the last row when the rows have two or more groupings. A sort by a column with two or more aggregations does not stop a grouped table.
