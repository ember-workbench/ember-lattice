---
'@ember-lattice/data': patch
---

- The server row model loads the rows of an open group again when all its rows went and then came back while the row of the group was out of view. Before, the open group had no rows until the user closed and opened it.
