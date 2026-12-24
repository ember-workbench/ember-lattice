---
'@ember-lattice/marquetry': patch
---

- `LatticeSheet` shows the new cells when the `sheets` of the spec change, for example while a model streams them. Before, the first sheets stayed on the page. A slow load of old sheets does not replace the new ones, and `dispose` ends the engine of each sheet that leaves the page.
- `LatticeSheet` reports an engine that cannot load, with the `report` of Marquetry. Before, the error was an unhandled rejection.
- `LatticeList` with a `selection` that is not bound follows the spec until the user selects an item.
