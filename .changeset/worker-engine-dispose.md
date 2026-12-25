---
'@ember-lattice/formula-ironcalc': patch
---

`createWorkerEngine` gives an engine with `dispose`: it ends the `Worker` or closes the `MessagePort`, and rejects the calls in flight and each later call. Only a `watch` does not reject then: it gives no changes. Before, the engine had no `dispose`, so a worker stayed in memory.
