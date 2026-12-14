# The Marquetry catalog entries for Lattice

The catalog entries are in this repo: the package `@ember-lattice/marquetry`
(`packages/marquetry`, ADR 0021). The main entry point has `LatticeGrid`, `LatticeList` and
`LatticeBoard`. The `/sheet` entry point has `LatticeSheet`. The tests are in
`test-app/tests/marquetry/`.

The Marquetry repo gets one change: a docs section that names the Lattice catalog. The change
is in `catalog-md.patch`. Do not apply it before `@ember-lattice/marquetry` is on npm, because
the section links to the package.

## What the release script must do

1. Publish `@ember-lattice/marquetry` with the other Lattice packages. This is a new npm name,
   so configure its trusted publisher on npm, as for each new package.
2. After the publish, apply the patch in a clone of `ember-workbench/ember-marquetry`, on a new
   branch:

   ```bash
   cd ~/dev/ember-marquetry
   git switch -c docs/lattice-catalog
   git apply ~/dev/ember-lattice/docs/release/marquetry-entry/catalog-md.patch
   ```

3. Run the Marquetry gate that covers the docs: `pnpm lint`, `pnpm format:check` and
   `pnpm guide:build` and `pnpm test:guide`.
4. Commit, push and open a pull request in `ember-workbench/ember-marquetry`. The change is docs
   only, so Marquetry needs no new release.

The patch adds the section "Catalogs from other libraries" at the end of
`docs-app/app/templates/concepts/catalog.md`. `git apply --check` passed on Marquetry commit
`104b6b8`. If the file changed after that commit, add the same section by hand.
