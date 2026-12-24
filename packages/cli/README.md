# ember-lattice

Copy the components of [Lattice](https://ember-workbench.dev/lattice/) into your Ember app, and
update them: the `add` command of shadcn/ui, for Ember.

```bash
npx ember-lattice add grid
```

This command writes the source of the Grid into `app/lattice/`: `grid/lattice-grid.gts` and the
files that it imports (the column declarations, the selection column, the keyboard and the
types). Then it installs the npm packages that the copy imports, for example
`@ember-lattice/core` and `@ember-lattice/virtual`. You own the copy. Change it as necessary.

The copy still uses the Lattice engine (`@ember-lattice/core`) and the virtualizer
(`@ember-lattice/virtual`) from npm. It uses the CSS classes of `@ember-lattice/theme`, and the
harnesses of `@ember-lattice/test-support` find it, as they find the Grid from npm.

## The components

`npx ember-lattice list` shows the names.

- The surfaces (`@ember-lattice/ember`, `@ember-lattice/sheet`): `grid`, `list`, `board`,
  `timeline`, `sheet`.
- The grid UI (`@ember-lattice/ui`): `column-menu`, `columns-panel`, `context-menu`,
  `editable-header`, `find-bar`, `grid-slots`, `quick-filter`, `side-bar`, `status-bar`,
  `toolbar`, and the filters `advanced-filter-builder`, `column-filter`, `condition-filter`,
  `floating-filter`, `group-filter`, `multi-filter`, `set-filter`.
- Editing (`@ember-lattice/editing`): `editing` (the `EditController`, the cell editor and the
  row editor) and `rich-select`.
- The charts (`@ember-lattice/charts`): `chart`, `range-chart`, `sparkline`.
- The column types (`@ember-lattice/column-types`): `column-types`.

`add board` also copies the `list`, because each lane of a board is a list. The copy of the
`sheet` has the sheet model too (`workbook.ts`, `sheet.ts`), because the surface imports its
types.

The engine, the virtualizer, the row models, the data sources, the wire protocol, the servers
and the test harnesses are not in the list. Install them from npm.

A copy of a part of `ui`, `editing`, `charts` or `sheet` imports `@ember-lattice/ember` from npm.
To use it with your copy of the Grid, change that import to your copy.

## Commands

```bash
ember-lattice add [components...] [options]
ember-lattice list
```

| Option          | Short | What it does                                                                      |
| --------------- | ----- | --------------------------------------------------------------------------------- |
| `--yes`         | `-y`  | Do not ask. Files that you changed stay as they are.                              |
| `--overwrite`   | `-o`  | Overwrite the files that exist                                                    |
| `--cwd <cwd>`   | `-c`  | The folder of your app (default: the current folder)                              |
| `--all`         | `-a`  | Add all the components                                                            |
| `--path <path>` | `-p`  | The folder of the copies (default: the path in `lattice.json`, or `app/lattice`)  |
| `--silent`      | `-s`  | Show no output                                                                    |
| `--dry-run`     |       | Show the changes, and write nothing                                               |
| `--diff [path]` |       | Show the diffs: the first five changed files, or the named file. Writes nothing   |
| `--view [path]` |       | Show the files of this version: the first five, or the named file. Writes nothing |

The first `add` writes `lattice.json`: the path of the copies, and a hash of each file that it
wrote. Later commands read it. Commit it with the copies.

The copies are TypeScript (`.gts` and `.ts`). Your app needs TypeScript and
`@babel/plugin-transform-typescript`.

`ember-lattice --version` shows the version. `--help` shows the usage.

## Update the copies

Run `add` again with the version that you want. A copy that you did not change gets the new
version. The CLI never overwrites a copy that you changed without a question:

```bash
npx ember-lattice@latest add grid --dry-run                  # the files that change
npx ember-lattice@latest add grid --diff lattice-grid.gts    # the change to one file
npx ember-lattice@latest add grid --overwrite                # use the new version
```

The guide page [Copy the source](https://ember-workbench.dev/lattice/guide/start/copy.md) has
the details.
