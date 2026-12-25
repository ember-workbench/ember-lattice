---
'@ember-lattice/state': patch
---

- `migrate` drops a key such as `constructor` or `__proto__` as an unknown key, and it does not throw for a migration that gives no state.
- `urlStore` with no router: Back to the state of before a save reaches the grid.
- `persistGridState`: a slow save ends before the next save of the same store starts, so an old state cannot win. Before, two fast changes could also make two personal views on a server.
- `persistGridState`: a state with no `globalFilter` clears the global filter, for example on Back.
