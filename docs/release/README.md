# Release Lattice

Lattice publishes to npm, PyPI and RubyGems.org through OIDC trusted publishing. On npm, an
optional `NPM_TOKEN` secret publishes a package that has no trust setting yet. No PyPI or
RubyGems.org token is stored in GitHub.

`.github/workflows/release.yml` and `scripts/release-kit/` come from the Ember Workbench release
kit. Do not edit them. Change `release-kit.json`, then run
`node scripts/release-kit/release-kit.mjs`. The test `scripts/release-kit.test.mjs` fails when
they are not current. `scripts/release-kit/README.md` has the details.

## Cut a release

1. Add a changeset (`pnpm changeset`) to each PR that changes a published npm package. While
   changesets are on `main`, the version job keeps a "chore: version packages" PR open.
2. Merge that PR.
3. Tag the merge commit with the new version, and push the tag:

   ```bash
   git switch main && git pull
   git tag -a v1.2.3 -m v1.2.3
   git push origin v1.2.3
   ```

The tag must be on `main`. It must also be the version of each public npm package.

## What the tag release does

- The `npm` job builds and runs `scripts/release-kit/publish.mjs`. It publishes each package
  that npm does not have at its version, with provenance. Each tarball must have `LICENSE.md`
  and `NOTICE` (`npm.legalFiles`).
- The `pypi-build` and `rubygems-build` jobs build the IronCalc module first (the `prebuild` of
  `release-kit.json`, ADR 0020). `hatch_build.py` and `lattice-grid.gemspec` stop a build that
  does not have it.
- The PyPI and RubyGems jobs publish only a version that the registry does not have. The
  versions of `lattice-grid` are not tied to the `v*` tag. To publish a new gem or Python
  version, change its version in the same release. With no new version, the publish job does
  not run.

If a run fails, run it again. Each job skips each version that is published.

## Trust: set it before the first release through OIDC

Set trust from your laptop, before you push the tag. `npm trust` needs npm 11.15.0 or later,
your npm login and 2FA.

```bash
node scripts/release-kit/trust.mjs           # dry run: read the list
node scripts/release-kit/trust.mjs --yes     # set trust on each npm package
```

The script also prints the values for PyPI and RubyGems.org. Use the environment `release`.

- **PyPI:** `lattice-grid` is not on PyPI. Add a pending publisher for it: repository
  `ember-workbench/ember-lattice`, workflow `release.yml`, environment `release`. The first release
  through OIDC then creates the project.
- **RubyGems.org:** `lattice-grid` 0.1.0 is on RubyGems.org. Add a trusted publisher to the
  gem: repository `ember-workbench/ember-lattice`, workflow `release.yml`, environment `release`.

After the first release through OIDC, lock each package. See "Lock down" in
`scripts/release-kit/README.md`.

## A new package

npm sets a trusted publisher only for a name that exists. Before the version PR that adds an npm
package merges, claim the name from your laptop:

```bash
node scripts/release-kit/claim.mjs @ember-lattice/<name> --yes
```

The script publishes a deprecated 0.0.0 stub with 2FA, and sets trust. The tag release then
publishes the first real version through OIDC.

A new PyPI project or gem needs no stub. Add a pending publisher (PyPI) or a trusted publisher
(RubyGems.org), add it to `release-kit.json`, and release.

## The version PR

A GitHub App opens the version PR, not `GITHUB_TOKEN`. GitHub runs no workflows for a push with
`GITHUB_TOKEN`, so the PR would get no checks. Until the App is set up, the version job does
not run. To set up the App:

1. Create a GitHub App with webhooks off. Give it the repository permissions **Contents: read
   and write** and **Pull requests: read and write**.
2. Install it on this repository.
3. Generate a private key. In this repository, add the variable `RELEASE_APP_CLIENT_ID` (the
   client ID of the App) and the secret `RELEASE_APP_PRIVATE_KEY` (the whole `.pem` file).
