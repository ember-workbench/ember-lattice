---
'@ember-lattice/formula': patch
---

- A formula can use a sheet name or a defined name with letters that are not ASCII, with no quotes: `=Umsätze!A1`, `=Straße1`. Before, the scanner read a part of the name as a ref, and the stored formula had `#REF!` in it.
- A delete moves the ends of a range that goes from the bottom to the top (`C4:A1`), as for `A1:C4`. Before, the range became `#REF!`. The Ruby collab server does the same.
