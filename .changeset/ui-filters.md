---
'@ember-lattice/ui': patch
---

- The condition filter and the floating filter show that the app removed or changed the filter. The floating filter keeps `>= ` while the user changes the number.
- The multi filter and the advanced filter builder show the filter of the table when they open again. Before, they were empty, and the next change dropped the filter that was there.
- The set filter works on a column of `Date` values with no column type, and an invalid date is a blank. Before, an invalid date made the filter throw.
- The find bar stays on a match when new rows have fewer matches.
- A column with no accessor or with `enableColumnFilter: false` has no floating filter, no "Filter…" menu item and no filter in the side bar.
- `groupKeysFilter` makes the paths again when the grouping changes.
