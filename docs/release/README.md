# Release Lattice

Lattice publishes to npm, PyPI and RubyGems.org through OIDC trusted publishing. On npm, an
optional `NPM_TOKEN` secret publishes a package that has no trust setting yet. No PyPI or
RubyGems.org token is stored in GitHub.

The [release kit](https://github.com/ember-workbench/release-kit) manages releases through `.github/workflows/release.yml`.
Each push to `main` starts Changesets and CI in parallel.
Changesets opens a draft version PR when changesets are pending. Updates preserve its draft or ready state.

1. Add a changeset with `pnpm changeset` for each change to a published package.
2. Review the proposed versions and changelogs in the version PR.
3. Select **Ready for review** to run product tests. All draft PRs skip these tests.
4. Merge the version PR after the checks pass.

After CI passes on the merge commit, the release App verifies the version changes and creates the tag.
The tag starts automatic publication. You can ignore the generic Changesets suggestion to publish manually.
The npm job uses trusted publishing with provenance and skips published versions.
The optional `NPM_TOKEN` supports packages without trusted publishing.

For the local tools, install dependencies in an adjacent `release-kit` checkout with `npm ci`.

## What the tag release does

- The `npm` job builds and runs the `publish-npm` action. It publishes each package
  that npm does not have at its version, with provenance. Each tarball must have `LICENSE.md`
  and `NOTICE` (`legal-files`).
- The `pypi-build` and `rubygems-build` jobs build the IronCalc module first (the `prebuild` of
  `.github/workflows/release.yml`, ADR 0020). `hatch_build.py` and `lattice-grid.gemspec` stop a build that
  does not have it.
- The PyPI and RubyGems jobs publish only a version that the registry does not have. The
  versions of `lattice-grid` are not tied to the `v*` tag. To publish a new gem or Python
  version, change its version in the same release. With no new version, the publish job does
  not run.

If a run fails, run it again. Each job skips each version that is published.

## Trust: set it before the first release through OIDC

Set trust from your laptop, before you merge the version PR. `npm trust` needs npm 11.15.0 or later,
your npm login and 2FA.

```bash
node ../release-kit/tools/trust.mjs           # dry run: read the list
node ../release-kit/tools/trust.mjs --yes     # set trust on each npm package
```

The script also prints the values for PyPI and RubyGems.org. Use the environment `release`.

- **PyPI:** `lattice-grid` is not on PyPI. Add a pending publisher for it: repository
  `ember-workbench/ember-lattice`, workflow `release.yml`, environment `release`. The first release
  through OIDC then creates the project.
- **RubyGems.org:** `lattice-grid` 0.1.0 is on RubyGems.org. Add a trusted publisher to the
  gem: repository `ember-workbench/ember-lattice`, workflow `release.yml`, environment `release`.

After the first release through OIDC, lock each package. See "Lock down" in
[the release kit guide](https://github.com/ember-workbench/release-kit).

## A new package

npm sets a trusted publisher only for a name that exists. Before the version PR that adds an npm
package merges, claim the name from your laptop:

```bash
node ../release-kit/tools/claim.mjs @ember-lattice/<name> --yes
```

The script publishes a deprecated 0.0.0 stub with 2FA, and sets trust. The tag release then
publishes the first real version through OIDC.

A new PyPI project or gem needs no stub. Add a pending publisher (PyPI) or a trusted publisher
(RubyGems.org), add it to `.github/workflows/release.yml`, and release.

## The version PR

A GitHub App opens the version PR, not `GITHUB_TOKEN`. GitHub runs no workflows for a push with
`GITHUB_TOKEN`, so the PR would get no checks. Until the App is set up, the version job does
not run. To set up the App:

1. Create a GitHub App with webhooks off. Give it the repository permissions **Contents: read
   and write** and **Pull requests: read and write**.
2. Install it on this repository.
3. Generate a private key. In this repository, add the variable `RELEASE_APP_CLIENT_ID` (the
   client ID of the App) and the secret `RELEASE_APP_PRIVATE_KEY` (the whole `.pem` file).
