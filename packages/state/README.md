# @ember-lattice/state

Grid state that lasts. This package keeps the state of a Lattice grid in the URL, in
localStorage and in saved views on a server. All stores use one `StateStore` interface.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## The state

`gridState(table, host?)` reads the state as JSON. `applyGridState(table, state, host?)` sets it
back. The state has these keys:

| Key                | Owner                       |
| ------------------ | --------------------------- |
| `v`                | The schema version.         |
| `columnOrder`      | The table.                  |
| `columnPinning`    | The table.                  |
| `columnSizing`     | The table.                  |
| `columnVisibility` | The table.                  |
| `sorting`          | The table.                  |
| `columnFilters`    | The table.                  |
| `globalFilter`     | The table.                  |
| `grouping`         | The table.                  |
| `expanded`         | The table.                  |
| `rowSelection`     | The table.                  |
| `pagination`       | The table.                  |
| `scroll`           | The Grid, through the host. |
| `activeCell`       | The Grid, through the host. |

The table has a key only when its feature is registered. The Grid gives its own keys through a
`GridStateHost`: `read()`, `apply(state)` and an optional `subscribe(listener)`.

## Versions and migrations

Each state has a schema version, `v`. `migrate(state)` upgrades an old state one version at a
time. The entry `migrations[v]` changes a state from version `v` to version `v + 1`.

After the upgrade, `migrate` checks each key. It drops an unknown key or a key with a bad value,
and it shows a warning. It never drops the full state for one bad key. When the input is not a
state, `migrate` gives `undefined`. It never throws, because the input can come from a URL.

When you change the shape of a key, do these steps:

1. Increase `SCHEMA_VERSION`.
2. Add a migration from the old version.
3. Add a test that upgrades a state of the old version.

## Stores

A `StateStore` has `load(key)`, `save(key, state)` and an optional `subscribe(key, listener)`.

- `urlStore({ router? })` keeps the state in one query param. The name of the param is the store
  key. The value is short and stable: JSON with one-letter keys and sorted keys, as base64url.
  A typical state (column order, one sort, two filters, three hidden columns, three column
  widths) is 346 characters.
  - With the Ember router service, the store reads `router.currentRoute.queryParams` and writes
    through `router.replaceWith`. The route must declare the query param, because Ember drops a
    query param that no controller declares.
  - Without a router, the store uses `location` and `history.replaceState`.
- `localStore({ prefix?, storage? })` keeps the state in localStorage. It never throws. When
  storage is not available (private mode), is full or holds bad JSON, the store does nothing.
- `serverStore(source, { view? })` keeps saved views through an async `ViewSource`:
  `listViews()`, `saveView(view)` and `deleteView(id)`.
  - `save(key, state)` writes only the personal view. It never writes over a locked view.
  - `saveView(key, { name, scope: 'shared', state })` saves a view for everyone. Only an explicit
    call does this.
  - To change a locked view, the call must set `locked`.

## Precedence

`resolveState({ url, personal, shared, defaults })` gives the state to show. The first layer that
is available wins as a whole, in this order: URL, personal view, shared view. Its missing keys
come from the defaults, not from a lower layer. Thus a shared link shows the same grid to each
person.

## Load and save

`persistGridState(table, { key, stores, host?, wait? })` loads the state from the first store
that has one. Then it saves each change to all stores, after a debounce (`wait`, 300 ms by
default). A store keeps only the keys that are different from the defaults. A store that
pushes a change (for example, the back button) applies it to the grid.

Call `persistGridState` before the grid renders. A sync store (URL, localStorage) then applies
before the first read of the table. An async store applies when it resolves. If the user changes
the grid before that, the change of the user wins. No save occurs during a render.

```ts
import Component from '@glimmer/component'
import { registerDestructor } from '@ember/destroyable'
import { service } from '@ember/service'
import type RouterService from '@ember/routing/router-service'
import { localStore, persistGridState, urlStore } from '@ember-lattice/state'

export default class Orders extends Component {
  @service declare router: RouterService
  table = makeOrdersTable()

  constructor(owner: unknown, args: object) {
    super(owner, args)
    const persist = persistGridState(this.table, {
      key: 'orders',
      stores: [urlStore({ router: this.router }), localStore()],
    })
    registerDestructor(this, () => persist.stop())
  }
}
```

In a test, use `await persist.flush()` to save at once. `settled()` does not wait for the
debounce timer.
