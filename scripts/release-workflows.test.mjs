// The promises of ci.yml, pages.yml and the site build, checked. release.yml comes from the
// Ember Workbench release kit: scripts/release-kit.test.mjs checks it, and the kit tests its
// template.
//
// The root has no YAML parser, so these read the workflow files as text, one top-level key or
// job at a time, with comments stripped.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const WORKFLOWS = join(dirname(fileURLToPath(import.meta.url)), '..', '.github', 'workflows')
const read = file => readFileSync(join(WORKFLOWS, file), 'utf8')

/** The text without YAML comments (a `#` at the start of a line or after whitespace). */
const uncommented = source =>
  source
    .split('\n')
    .map(line => line.replace(/(^|\s)#.*$/, ''))
    .filter(line => line.trim())
    .join('\n')

const depth = line => line.match(/^ */)[0].length

/** The lines of `key:` at the given indent, up to the next line that isn't nested under it. */
function block(source, key, indent = '') {
  const lines = uncommented(source).split('\n')
  const start = lines.findIndex(line => new RegExp(`^${indent}${key}:( |$)`).test(line))
  assert.notEqual(start, -1, `\`${indent}${key}:\` is in the workflow`)
  const end = lines.findIndex((line, i) => i > start && depth(line) <= indent.length)
  return lines.slice(start, end === -1 ? undefined : end).join('\n')
}

const job = (source, name) => block(source, name, '  ')

test('ci.yml runs each gate on Node 24.11.1, and the Ember suite on 6.12 too', () => {
  const source = uncommented(read('ci.yml'))
  for (const gate of ['format:check', 'lint', 'typecheck', 'build', 'test', 'test:ember']) {
    assert.match(source, new RegExp(`run: pnpm ${gate}$`, 'm'), `ci.yml runs pnpm ${gate}`)
  }
  assert.match(source, /node --test bench\/\*\.test\.mjs/)
  const versions = [...source.matchAll(/node-version: (.+)$/gm)].map(match => match[1])
  assert.ok(versions.length > 0)
  assert.ok(
    versions.every(version => version === '24.11.1'),
    versions.join(', '),
  )
  assert.match(source, /ember: \['7\.3', '6\.12'\]/)
  assert.match(source, /s\/\^overrides:\$\/&\\n {2}ember-source: ~\$\{\{ matrix\.ember \}\}\.0\//)
})

test('ci.yml runs each part of the Ember suite, and one job fails unless they all passed', () => {
  const shards = /SHARDS = \[(.+)\] as const/.exec(
    readFileSync(join(WORKFLOWS, '..', '..', 'test-app', 'tests', 'shard.ts'), 'utf8'),
  )[1]
  const tests = job(read('ci.yml'), 'ember-tests')
  assert.ok(tests.includes(`shard: [${shards}]`), `ci.yml has the shards ${shards}`)
  assert.match(tests, /run: pnpm test:ember\n {8}env:\n {10}EMBER_SHARD: \$\{\{ matrix\.shard \}\}/)
  const versions = /ember: \[.+\]/.exec(tests)[0]
  const gate = job(read('ci.yml'), 'ember')
  assert.ok(gate.includes(versions), versions)
  assert.match(gate, /^ {4}needs: ember-tests$/m)
  assert.match(gate, /^ {4}if: always\(\)$/m)
  assert.match(gate, /run: test "\$RESULT" = success$/m)
  assert.match(gate, /RESULT: \$\{\{ needs\.ember-tests\.result \}\}/)
})

test('ci.yml pins every action by commit SHA, with the version in a comment', () => {
  const uses = [...read('ci.yml').matchAll(/uses: (.+)$/gm)].map(match => match[1])
  assert.ok(uses.length > 0)
  for (const use of uses) assert.match(use, /^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d/, use)
})

// The three Postgres jobs use one service. The tests skip when the server does not answer, so
// each job first proves that the server answers.
const POSTGRES = /services:\n {6}postgres:\n {8}image: postgres:17\n/

test('ci.yml runs the Node server tests on a Postgres service', () => {
  const pg = job(read('ci.yml'), 'postgres')
  assert.match(pg, POSTGRES)
  assert.match(pg, /POSTGRES_HOST_AUTH_METHOD: trust/)
  assert.match(pg, /LATTICE_TEST_PG_URL: postgres:\/\/postgres@localhost:5432\/postgres/)
  assert.match(pg, /run: psql -c 'select 1'/)
  assert.match(pg, /run: pnpm vitest run packages\/server$/m)
})

test('ci.yml runs the Ruby gem checks on Postgres, with the full repository', () => {
  const ruby = job(read('ci.yml'), 'ruby')
  assert.match(ruby, POSTGRES)
  assert.match(ruby, /uses: ruby\/setup-ruby@/)
  assert.match(ruby, /working-directory: ruby\/lattice-grid/)
  assert.match(ruby, /LATTICE_PG: '1'/)
  assert.match(ruby, /PGHOST: localhost/)
  assert.match(ruby, /PGUSER: postgres/)
  assert.match(ruby, /bundle exec rspec/)
  assert.match(ruby, /run: bundle exec rubocop$/m)
  assert.match(ruby, /run: gem build lattice-grid\.gemspec$/m)
  // The specs read packages/protocol/conformance/cases.v1.json.
  assert.doesNotMatch(ruby, /sparse-checkout/)
})

const WASM_DOWNLOAD =
  /uses: actions\/download-artifact@.*\n {8}with:\n {10}name: ironcalc-wasi\n {10}path: wasm\/ironcalc-wasi\/target\/wasm32-wasip1\/release\n/

// ADR 0020: the .wasm is not in git. One job builds it, and the Ruby and Python jobs test and
// pack that file.
test('ci.yml builds the IronCalc WASI module, with a cache by Cargo.lock', () => {
  const wasm = job(read('ci.yml'), 'wasm')
  assert.match(wasm, /working-directory: wasm\/ironcalc-wasi/)
  assert.match(wasm, /uses: actions\/cache@/)
  assert.match(wasm, /key: .*\$\{\{ hashFiles\('wasm\/ironcalc-wasi\/Cargo\.lock'\) \}\}/)
  assert.match(wasm, /run: rustup toolchain install$/m)
  assert.match(wasm, /run: cargo test --locked$/m)
  assert.match(wasm, /run: cargo build --locked --release --target wasm32-wasip1$/m)
  assert.match(wasm, /uses: actions\/upload-artifact@/)
  assert.match(
    wasm,
    /path: wasm\/ironcalc-wasi\/target\/wasm32-wasip1\/release\/ironcalc_wasi\.wasm/,
  )
})

test('ci.yml gives the built module to the Ruby and Python jobs, and packs it', () => {
  const ci = read('ci.yml')
  for (const name of ['ruby', 'python', 'python-postgres']) {
    const j = job(ci, name)
    assert.match(j, /needs: wasm$/m, name)
    assert.match(j, WASM_DOWNLOAD, name)
  }
  const wasmFile =
    '\\.\\.\\/\\.\\.\\/wasm\\/ironcalc-wasi\\/target\\/wasm32-wasip1\\/release\\/ironcalc_wasi\\.wasm'
  const ruby = job(ci, 'ruby')
  assert.match(ruby, new RegExp(`run: mkdir -p wasm && cp ${wasmFile} wasm\\/\\n.*run: gem build`))
  const python = job(ci, 'python')
  assert.match(
    python,
    new RegExp(
      `run: cp ${wasmFile} src\\/lattice_grid\\/collab\\/ironcalc\\.wasm\\n.*run: python -m build`,
    ),
  )
  for (const name of ['python', 'python-postgres']) {
    assert.match(job(ci, name), /pip install -e '\.\[collab\]'/, name)
  }
})

const PYTHON_CHECKS = [
  /run: ruff check$/m,
  /run: ruff format --check$/m,
  /run: mypy$/m,
  /pytest/,
  /run: python -m build$/m,
]

test('ci.yml runs the Python checks on 3.11 to 3.13 with SQLite', () => {
  const py = job(read('ci.yml'), 'python')
  assert.match(py, /python: \['3\.11', '3\.12', '3\.13'\]/)
  assert.match(py, /uses: actions\/setup-python@/)
  assert.match(py, /working-directory: python\/lattice-grid/)
  for (const check of PYTHON_CHECKS) assert.match(py, check)
  assert.doesNotMatch(py, /services:/)
})

test('ci.yml runs the Python tests on Postgres with an en_US.UTF-8 locale', () => {
  const py = job(read('ci.yml'), 'python-postgres')
  assert.match(py, POSTGRES)
  assert.match(py, /POSTGRES_INITDB_ARGS: --locale=en_US\.UTF-8/)
  assert.match(
    py,
    /LATTICE_TEST_POSTGRES_URL: postgresql\+psycopg:\/\/postgres@localhost:5432\/lattice_test_py/,
  )
  assert.match(py, /run: psql -c 'select 1'/)
  assert.match(py, /pytest/)
})

test('ci.yml runs the cross-browser checks in Chromium, Firefox and WebKit', () => {
  const browsers = job(read('ci.yml'), 'browsers')
  assert.match(browsers, /browser: \[chromium, firefox, webkit\]/)
  assert.match(
    browsers,
    /run: pnpm exec playwright install --with-deps \$\{\{ matrix\.browser \}\}$/m,
  )
  assert.match(browsers, /run: pnpm --filter @ember-lattice\/theme build$/m)
  assert.match(browsers, /BROWSERS: \$\{\{ matrix\.browser \}\}/)
  assert.match(browsers, /run: node --test scripts\/browser-checks\.mjs$/m)
})

test('pages.yml builds the guide, the stories and the Joinery tokens, then checks the links', () => {
  const source = read('pages.yml')
  const build = job(source, 'build')
  const runs = [...build.matchAll(/^ {6}- run: (.+)$/gm)].map(match => match[1])
  assert.deepEqual(runs, [
    'pnpm install --frozen-lockfile',
    'pnpm build',
    'pnpm guide:build',
    'pnpm site:build',
    'pnpm site:check',
  ])
  // The link check runs before the upload, so a broken site never deploys.
  assert.ok(build.indexOf('pnpm site:check') < build.indexOf('upload-pages-artifact'))
  assert.match(build, /path: docs\/site$/m)
  // The deploy is a second job, so the artifact is ready when it starts. It tries one more
  // time after a wait, so a short refusal from Pages needs no re-run by hand.
  const deploy = job(source, 'deploy')
  assert.match(deploy, /^ {4}needs: build$/m)
  assert.match(deploy, /- id: deployment\n {8}continue-on-error: true\n/)
  assert.match(deploy, /- id: retry\n {8}if: steps\.deployment\.outcome == 'failure'\n/)
  const paths = block(source, 'on')
  const watched = ['docs/site/**', 'docs-app/**', 'test-app/**', 'scripts/site-*.mjs']
  // The skillsaw knowledge base: site:docs writes it as one bundle into docs/site/docs.
  watched.push(
    'docs/adr/**',
    'docs/prd/**',
    'docs/index.html',
    'docs/tree.json',
    '.skillsaw/config.json',
  )
  for (const path of watched) {
    assert.ok(paths.includes(`- '${path}'`), path)
  }
})

test('site:build puts the Jig stories in docs/site/stories and the knowledge base in docs/site/docs, and git ignores the built parts', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  assert.equal(scripts['stories:build'], 'pnpm --filter test-app build:jig')
  assert.equal(
    scripts['site:build'],
    'pnpm site:css && pnpm stories:build && rm -rf docs/site/stories && cp -R test-app/dist-jig docs/site/stories && pnpm site:docs',
  )
  assert.equal(
    scripts['site:docs'],
    'npx -y @skillsaw/cli@0.6 publish tree --assets files --out docs/site/docs',
  )
  assert.equal(scripts['site:css'], 'node scripts/site-css.mjs')
  assert.equal(scripts['site:check'], 'node scripts/site-links.mjs')
  const gitignore = readFileSync(join(root, '.gitignore'), 'utf8')
  const prettierignore = readFileSync(join(root, '.prettierignore'), 'utf8')
  for (const dir of [
    'docs/site/stories/',
    'docs/site/joinery/',
    'docs/site/guide/',
    'docs/site/docs/',
  ]) {
    assert.match(gitignore, new RegExp(`^${dir}$`, 'm'), `.gitignore: ${dir}`)
    assert.match(prettierignore, new RegExp(`^${dir}$`, 'm'), `.prettierignore: ${dir}`)
  }
})
