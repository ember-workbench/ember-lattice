# Copy the source

Copy the source of a component into your app, so that you can change it.

Most apps install Lattice from npm (see [Installation](/start/installation.md)) and get each fix
with an update. To change the markup or the behavior of a component, not only its look, copy it
into your app, as the `add` command of shadcn/ui does. `npx ember-lattice add` writes the source
of the component into your app. You own the copy, and you can change it. The copy still uses the
Lattice engine and the Lattice CSS, and the harnesses still test it.

## Add a component

```bash
npx ember-lattice add grid
```

```text
Created app/lattice/grid/lattice-grid.gts
Created app/lattice/grid/cell-state.ts
Created app/lattice/grid/range-rows.ts
Created app/lattice/grid/types.ts
Created app/lattice/grid/frame.gts
Created app/lattice/grid/columns/declarations.gts
Created app/lattice/grid/columns/registry.ts
Created app/lattice/grid/columns/column-def.ts
Created app/lattice/grid/selection.gts
Created app/lattice/grid/row-number.ts
Created app/lattice/grid/header.gts
Created app/lattice/grid/rows.gts
Created app/lattice/grid/views.ts
Created app/lattice/grid/overlay.gts
Created app/lattice/grid/place.ts
Created app/lattice/pointer.ts
Created app/lattice/grid/clipboard.ts
Created app/lattice/grid/keyboard.ts
Created app/lattice/grid/state-host.ts
Created app/lattice/grid/alignment.ts
Created app/lattice/grid/auto-columns.ts
Created app/lattice/grid/columns/owned-table.ts
Created app/lattice/grid/columns/memo.ts
```

The command copies the component and each file that it imports: for the Grid, the column
declarations, the selection column, the keyboard model and the types. The copies keep the folder
layout of the package, so their imports of each other work with no change. When a component uses
a different component, the command copies that component too. For example, `add board` also
copies the List, because each lane of a board is a list.

Then the command installs the npm packages that the copies import and that your app does not
have yet, for example `@ember-lattice/core` and `@ember-lattice/virtual`. It uses the package
manager of your lockfile. Name more than one component, or give `--all`.

Import a copy from your app by its path:

```gts
import LatticeGrid from 'my-app/lattice/grid/lattice-grid.gts'

<template>
  <div class='orders'>
    <LatticeGrid @data={{@orders}} @label='Orders' as |g|>
      <g.Column @id='customer' @label='Customer' @sortable={{true}} />
      <g.Column @id='total' @label='Total' @align='end' />
    </LatticeGrid>
  </div>
</template>
```

The copies are TypeScript (`.gts` and `.ts`), as the source of Lattice is. Thus, your app needs
TypeScript and `@babel/plugin-transform-typescript` in its Babel config. The CLI tells you when
your `package.json` does not have `typescript`.

## The components

`npx ember-lattice list` shows the names.

| Package                       | Components                                                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@ember-lattice/ember`        | `grid`, `list`, `board`, `timeline`                                                                                                              |
| `@ember-lattice/sheet`        | `sheet`                                                                                                                                          |
| `@ember-lattice/ui`           | `column-menu`, `columns-panel`, `context-menu`, `editable-header`, `find-bar`, `grid-slots`, `quick-filter`, `side-bar`, `status-bar`, `toolbar` |
| `@ember-lattice/ui` (filters) | `advanced-filter-builder`, `column-filter`, `condition-filter`, `floating-filter`, `group-filter`, `multi-filter`, `set-filter`                  |
| `@ember-lattice/editing`      | `editing` (the `EditController`, the cell editor and the row editor), `rich-select`                                                              |
| `@ember-lattice/charts`       | `chart`, `range-chart`, `sparkline`                                                                                                              |
| `@ember-lattice/column-types` | `column-types`                                                                                                                                   |

The copy of the `sheet` has the sheet model too (`workbook.ts` and `sheet.ts`), because the
surface imports its types. A `Workbook` from `@ember-lattice/sheet` works with the copy.

## What stays on npm

A copy is the Ember layer of a component. The layers under it stay in packages:

- **The engine**: `@ember-lattice/core` (columns, rows, state and the row model pipeline) and
  `@ember-lattice/virtual` (the virtualizer). The CLI installs them.
- **The data**: the row models, the data sources, the wire protocol and the servers. Install
  them from npm when you need them. Read [Row models](/data/row-models.md).
- **The styles**: `@ember-lattice/theme`. A copy renders the same `lt-*` classes, so keep the
  `lattice.css` import of [Installation](/start/installation.md). The CLI tells you when your
  app does not have the theme. [Styles](/design/styles.md) also applies to the copies.
- **The tests**: `@ember-lattice/test-support`. A copy keeps its roles, its labels and its
  classes, so its harness finds it and uses it with no change:

```gts
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import LatticeGrid from 'my-app/lattice/grid/lattice-grid.gts'

test('the copy shows the orders', async function (assert) {
  await render(
    <template>
      <div class='orders'>
        <LatticeGrid @data={{orders}} @label='Orders' as |g|>
          <g.Column @id='customer' @label='Customer' />
        </LatticeGrid>
      </div>
    </template>,
  )
  const grid = GridHarness.named(ember(), 'Orders')
  await assert.harness(grid.cell(0, 'customer')).readsAs('Ada Lovelace')
})
```

A copy of a part of `ui`, `editing`, `charts` or `sheet` imports `@ember-lattice/ember` from npm,
for example the types of the grid. To use the part with your copy of the Grid, change that import
to your copy.

## lattice.json

The first `add` writes `lattice.json` in the root folder of your app. The file has the folder of
the copies (`app/lattice`), and a hash of each file that the command wrote. With the hashes, a
later `add` can tell a copy that you changed from a copy that you did not change:

```json
{
  "path": "app/lattice",
  "files": {
    "grid/alignment.ts": "766bce27…",
    "grid/lattice-grid.gts": "befba27f…"
  }
}
```

Commit it with the copies. Later commands read it, so an update goes to the folder of the first
copy. To put the copies in a different folder, give `--path` to the first `add`
(`npx ember-lattice add grid --path app/grids`). After that, `--path` must agree with the path in
the file, so the copies are never in two folders. To move them, move the files and change
`path`.

## Update a copy

Your copies do not change when Lattice changes. To update a copy, run `add` again with the
version that you want. The command updates each copy that you did not change. It asks before it
overwrites a copy that you changed. Look at the changes first:

1. See the files that change:

   ```bash
   npx ember-lattice@latest add grid --dry-run
   ```

   The command shows each file as `create`, `update`, `overwrite` or `unchanged`, and the npm
   packages that it installs. An `update` replaces a file of an earlier version that you did not
   change. An `overwrite` replaces a file that you changed, so `add` asks first. Line endings and
   a missing last newline are not changes. An update that needs a newer engine installs it.

2. Compare a changed file with the file of this version:

   ```bash
   npx ember-lattice@latest add grid --diff lattice-grid.gts
   ```

   With no file name, `--diff` shows the first five changed files. `--view` shows the files of
   this version.

3. Use the new version, or merge it by hand. To replace your files with the files of this
   version:

   ```bash
   npx ember-lattice@latest add grid --overwrite
   ```

   With no `--overwrite`, `add` asks before it replaces each file that you changed. With
   `--yes`, or in CI with no terminal, it keeps your files and shows them in a list. A file that
   it keeps is a changed file the next time too.

## Options

```bash
npx ember-lattice add [components...] [options]
```

| Option          | Short | What it does                                                                           |
| --------------- | ----- | -------------------------------------------------------------------------------------- |
| `--yes`         | `-y`  | Do not ask. Files that you changed stay as they are.                                   |
| `--overwrite`   | `-o`  | Overwrite the files that exist.                                                        |
| `--cwd <cwd>`   | `-c`  | The folder of your app. The default is the current folder.                             |
| `--all`         | `-a`  | Add all the components.                                                                |
| `--path <path>` | `-p`  | The folder of the copies. The default is the path in `lattice.json`, or `app/lattice`. |
| `--silent`      | `-s`  | Show no output.                                                                        |
| `--dry-run`     |       | Show the changes, and write nothing.                                                   |
| `--diff [path]` |       | Show the diffs: the first five changed files, or the named file. Writes nothing.       |
| `--view [path]` |       | Show the files of this version: the first five, or the named file. Writes nothing.     |
| `--help`        | `-h`  | Show the usage.                                                                        |

These are the options of the shadcn/ui `add` command, with the same names and short forms.
`npx ember-lattice --version` shows the version of the CLI. Each release of Lattice has a
release of the CLI with the same version, and the CLI has the source of that release.

## What the CLI does not copy

- **The engine and the virtualizer**: `@ember-lattice/core` and `@ember-lattice/virtual`. The
  copies import them from npm.
- **The data**: the row models, the data sources, the protocol, the state stores and the
  servers.
- **The theme**: `@ember-lattice/theme`. Change the look with the tokens and your own CSS. Read
  [Styles](/design/styles.md).
- **The harnesses**: `@ember-lattice/test-support`.
