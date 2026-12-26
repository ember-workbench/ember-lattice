---
'@ember-lattice/data': patch
---

`refresh()` during a load is not lost. When the rows change while a block of `InfiniteRowModel` or `ServerRowModel` loads, the block shows the answer, and then loads again if it is in view. Before, the model showed the old rows until the next refresh. An answer from before the change does not replace a newer row count, and it does not move or remove an open group. A block that was already loading, or that loaded after the change, does not load a second time when its group moves to a different block.
