---
'@ember-lattice/server': patch
---

- Rows handler, Postgres: a cursor on a `timestamptz` or a `timestamp` column keeps the microseconds. Before, the next page could give the same rows again and again, or no rows.
- Collab server: a submit that the store does not take leaves no trace, and the client can send it again. An entry that the store saved before it failed goes to all the clients. Before, the server kept the op, and the sequence had a gap.
- Collab server: a doc opens again after an open that failed. Before, the failure stayed until a restart, and Node got an unhandled rejection.
- Collab server: a `send` that throws closes only its own link. Before, the clients after it did not get the ops.
- Collab server: a link that joins a different doc, or joins with a new client ID, leaves the first one. A join that ends after the close does not add the link.
- Collab server: a snapshot that does not save does not reject the submit. The server writes the error to the console.
