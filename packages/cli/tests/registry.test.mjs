// The registry of this repo: copy.config.json gives the Ember parts of Lattice that an app can
// own (the surfaces, the grid UI, editing, the charts and the column types), and a copy of each
// one has every file that it imports.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRegistry } from '../lib/build-registry.mjs'
import { run } from '../lib/copy.mjs'

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = mkdtempSync(join(tmpdir(), 'lattice-registry-'))
const manifest = buildRegistry({ configFile: join(pkg, 'copy.config.json'), outDir })
const version = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version

const SURFACES = ['grid', 'list', 'board', 'timeline', 'sheet']
const UI = [
  'column-menu',
  'columns-panel',
  'context-menu',
  'editable-header',
  'grid-slots',
  'quick-filter',
  'side-bar',
  'status-bar',
  'toolbar',
  'find-bar',
  'advanced-filter-builder',
  'column-filter',
  'condition-filter',
  'floating-filter',
  'group-filter',
  'multi-filter',
  'set-filter',
]
const OTHERS = ['editing', 'rich-select', 'chart', 'range-chart', 'sparkline', 'column-types']

test('the registry has the surfaces, the grid UI, editing, the charts and the column types', () => {
  assert.deepEqual(Object.keys(manifest.items).sort(), [...SURFACES, ...UI, ...OTHERS].sort())
  assert.equal(manifest.command, 'ember-lattice')
  assert.equal(manifest.config, 'lattice.json')
  assert.equal(manifest.path, 'app/lattice')
  assert.equal(manifest.version, version)
})

test('the items come from the Ember packages, not from the engine, the data or the server', () => {
  const allowed = [
    '@ember-lattice/ember',
    '@ember-lattice/sheet',
    '@ember-lattice/ui',
    '@ember-lattice/editing',
    '@ember-lattice/charts',
    '@ember-lattice/column-types',
  ]
  for (const [name, item] of Object.entries(manifest.items)) {
    assert.ok(allowed.includes(item.package), `${name}: ${item.package}`)
  }
})

test('each file of each item is in the registry', () => {
  for (const [name, item] of Object.entries(manifest.items)) {
    for (const file of item.files)
      assert.ok(existsSync(join(outDir, 'files', file)), `${name}: ${file}`)
    for (const other of item.registryDependencies)
      assert.ok(manifest.items[other], `${name}: ${other}`)
    for (const dependency of item.dependencies) {
      assert.ok(manifest.dependencies[dependency], `${name}: ${dependency}`)
    }
  }
})

test('an item that uses another item names it', () => {
  assert.ok(manifest.items.board.registryDependencies.includes('list'))
  assert.ok(manifest.items['grid-slots'].registryDependencies.includes('column-menu'))
  assert.ok(manifest.items['grid-slots'].registryDependencies.includes('floating-filter'))
  assert.ok(manifest.items.editing.registryDependencies.includes('rich-select'))
})

test('the copy of editing has the column options of editing (index.ts)', () => {
  assert.equal(manifest.items.editing.files[0], 'editing/index.ts')
  assert.ok(manifest.items.editing.files.includes('editing/controller.ts'))
  assert.ok(manifest.items.editing.files.includes('editing/cell-editor.gts'))
})

test('the copies install the Lattice packages at the version of this release', () => {
  assert.deepEqual(
    manifest.items.grid.dependencies.filter(name => name.startsWith('@ember-lattice/')),
    ['@ember-lattice/core', '@ember-lattice/virtual'],
  )
  for (const name of ['@ember-lattice/core', '@ember-lattice/virtual', '@ember-lattice/ember']) {
    assert.equal(manifest.dependencies[name], `^${version}`, name)
  }
})

test('add grid copies the grid and the files that it imports into app/lattice', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'lattice-app-'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'my-app' }))
  const installs = []
  const out = []
  const code = await run(['add', 'grid'], {
    cwd,
    registryDir: outDir,
    isTTY: false,
    stdout: text => out.push(text),
    stderr: () => {},
    install: (pm, specs) => installs.push({ pm, specs }),
  })
  assert.equal(code, 0)
  for (const file of ['grid/lattice-grid.gts', 'grid/types.ts', 'grid/columns/declarations.gts']) {
    assert.equal(
      readFileSync(join(cwd, 'app/lattice', file), 'utf8'),
      readFileSync(join(outDir, 'files', file), 'utf8'),
      file,
    )
  }
  assert.ok(existsSync(join(cwd, 'lattice.json')))
  assert.equal(installs[0].pm, 'npm')
  assert.ok(installs[0].specs.includes(`@ember-lattice/core@^${version}`))
  assert.ok(installs[0].specs.includes(`@ember-lattice/virtual@^${version}`))
  assert.match(out.join(''), /@ember-lattice\/theme/)
})

test('add board also copies the list that each lane uses', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'lattice-app-'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'my-app' }))
  const code = await run(['add', 'board'], {
    cwd,
    registryDir: outDir,
    isTTY: false,
    stdout: () => {},
    stderr: () => {},
    install: () => {},
  })
  assert.equal(code, 0)
  assert.ok(existsSync(join(cwd, 'app/lattice/board/lattice-board.gts')))
  assert.ok(existsSync(join(cwd, 'app/lattice/list/lattice-list.gts')))
})
