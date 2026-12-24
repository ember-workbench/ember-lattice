// The `ember-lattice` command, through its bin: it gives each command to the copy engine
// (lib/copy.mjs), which reads the registry of the package. The test builds that registry first,
// as the `build` script does.
import { before, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { buildRegistry } from '../lib/build-registry.mjs'

const pkg = fileURLToPath(new URL('..', import.meta.url))
const bin = join(pkg, 'bin/ember-lattice.mjs')
const { version } = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8'))

const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' })

before(() => {
  buildRegistry({ configFile: join(pkg, 'copy.config.json'), outDir: join(pkg, 'registry') })
})

test('--help prints the usage and exits 0', () => {
  const run = cli('--help')
  assert.equal(run.status, 0)
  assert.match(run.stdout, /Usage: ember-lattice add \[components\.\.\.\] \[options\]/)
  assert.match(run.stdout, /ember-lattice list/)
})

test('--version prints the version of the package', () => {
  const run = cli('--version')
  assert.equal(run.status, 0)
  assert.equal(run.stdout.trim(), version)
})

test('list prints the components, one on each line', () => {
  const run = cli('list')
  assert.equal(run.status, 0)
  const names = run.stdout.trim().split('\n')
  for (const name of ['grid', 'list', 'board', 'sheet', 'toolbar', 'editing']) {
    assert.ok(names.includes(name), name)
  }
})

test('an unknown component exits 1 and names the near components', () => {
  const run = cli('add', 'gird')
  assert.equal(run.status, 1)
  assert.match(run.stderr, /Unknown component "gird"\. Did you mean: grid/)
})

test('no command prints the usage and exits 1', () => {
  const run = cli()
  assert.equal(run.status, 1)
  assert.match(run.stdout, /Usage:/)
})

test('add --dry-run shows the files of the grid and writes nothing', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'lattice-bin-'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'my-app' }))
  const run = cli('add', 'grid', '--dry-run', '--cwd', cwd)
  assert.equal(run.status, 0)
  assert.match(run.stdout, /create +app\/lattice\/grid\/lattice-grid\.gts/)
  assert.match(run.stdout, /create +lattice\.json/)
  assert.equal(existsSync(join(cwd, 'app')), false)
  assert.equal(existsSync(join(cwd, 'lattice.json')), false)
})
