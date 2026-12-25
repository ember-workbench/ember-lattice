---
'@ember-lattice/marquetry': patch
---

- `LatticeSheet` shows the new cells when the `sheets` of the spec change, for example while a model streams them. Before, the first sheets stayed on the page. New `sheets` replace the sheet, so the edits of the user in it go, and also the text in an open editor and the undo steps. The edits stay when a different part of the spec or the state changes, when the new `sheets` do not load, and when the spec has the sheets on the page again.
- A slow load of old sheets does not replace newer ones. The component calls `dispose` on the engine of each sheet that leaves the page. The engine of `createWorkerEngine` ends its worker then.
- `LatticeSheet` reports an engine that cannot load, or an `engine` function that throws, with the `report` of Marquetry. Before, the error was an unhandled rejection.
- `LatticeList` with a `selection` that is not bound follows the spec until the user selects an item.
