---
'@ember-lattice/data-graphql': patch
---

`relayDataSource`: an edge with a null `node` gives no row (its cursor still counts), and an abort during the read of the body rejects with the abort error.
