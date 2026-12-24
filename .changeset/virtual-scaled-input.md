---
'@ember-lattice/virtual': patch
---

- Scaled scroll: Space and Shift+Space on the scroll element move by one page. Before, the browser moved the scroll position by one page of the sizer, so a very long list skipped many rows.
- Scaled scroll: a key with Ctrl, Alt or Meta stays with the browser.
- Scaled scroll: at the start and at the end of the list, the wheel scrolls the page around the list.
