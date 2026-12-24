# Installation

## Install the packages

Lattice needs ember-source 6.12 or later. The Ember packages are v2 add-ons. Install the engine,
the surfaces and the theme:

```bash
pnpm add @ember-lattice/core @ember-lattice/ember @ember-lattice/theme
pnpm add @ember-joinery/ember
```

Or copy the source of a surface into your app in place of `@ember-lattice/ember`, so that you
can change it ([Copy the source](/start/copy.md)). The copy still uses the engine and the theme:

```bash
npx ember-lattice add grid
```

Add more packages when you need them:

| Package                    | Use                                                                           |
| -------------------------- | ----------------------------------------------------------------------------- |
| `@ember-lattice/data`      | Row models from a server: infinite, cursor, server, viewport                  |
| `@ember-lattice/ui`        | Filters, menus, the side bar, the status bar and find                         |
| `@ember-lattice/editing`   | Cell editing, batch edit, undo, the clipboard, fill handle                    |
| `@ember-lattice/state`     | The grid state in the URL, in localStorage or on a server                     |
| `@ember-lattice/export`    | CSV, XLSX and PDF                                                             |
| `@ember-lattice/charts`    | Sparklines and charts                                                         |
| `@ember-lattice/protocol`  | The wire protocol, for a server in TypeScript                                 |
| `@ember-lattice/marquetry` | Marquetry catalog entries: a model streams a grid, a list, a board or a sheet |

## Load the styles

Lattice uses the Joinery tokens. Load the Joinery tokens and a Joinery theme first. Then load
`lattice.css`:

```css
@import '@ember-joinery/ember/tokens.css';
@import '@ember-joinery/ember/themes/zinc.css';
@import '@ember-joinery/ember/joinery.css';
@import '@ember-lattice/theme/lattice.css';
```

You can also import the files from your `app.ts`. All Lattice rules are in the `lattice` cascade
layer, after the `joinery` layer. All selectors are in `:where()`, so one class in your own CSS
overrides a Lattice rule. Read [Styles](/design/styles.md) for the tokens and the presets.

Load `joinery.css` only if your app uses the Joinery components. Its rules can make the grid
layout slower. Read [Performance](/design/performance.md).

## The first grid

A grid needs data, a label and its columns. Give the rows as `@data`. Declare each column in the
block of the grid with `<g.Column>`. The grid makes the table from the declarations:

<Example @name="start-first-grid" @title="The first grid" @fullWidth={{true}} />

`@id` is the column ID. It is also the key of the value in a row, unless you give `@field`.
`@label` is the header text. A new array in `@data` shows the new rows.

Three rules apply to every grid:

1. **Give the grid a parent with a height.** The grid fills its parent. A parent with no height
   gives a grid with no height, and the grid cannot virtualize its rows.
2. **Give the grid a label.** `@label` is the accessible name of the grid.
3. **Ask for each feature on the column.** A column sorts only with `@sortable={{true}}`, and
   resizes only with `@resizable={{true}}`. A feature that the grid does not have by default
   goes in `@features`. Read [Columns](/features/columns.md).

The grid can also show a table that your app makes with `constructTable`. Read
[Engine API](/features/engine-api.md) for when to do this.

## Testing

`@ember-lattice/test-support` has a harness for each surface. `GridHarness` finds a grid by its
label and reads it through the ARIA attributes. Install `@harnessed-ts/ember` for the `ember()`
driver and `@harnessed-ts/qunit` for `assert.harness`. Call `install(QUnit)` from
`@harnessed-ts/qunit` one time in `tests/test-helper.ts`. The guide's test of the first grid
(`docs-app/tests/examples/start-first-grid-test.gts`) is:

```ts
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'

const grid = GridHarness.named(ember(), 'Orders')
assert.strictEqual(await grid.rowCount(), 48)
await assert.harness(grid.cell(0, 'customer')).readsAs('Ada Lovelace')
```

## Next steps

- [The Grid surface](/surfaces/grid.md): sorting, pinning, selection and the keyboard.
- [Columns](/features/columns.md): column declarations, header groups, sizes and order.
- [Row models](/data/row-models.md): data from a server.
