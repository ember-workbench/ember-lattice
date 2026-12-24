// The site shows the shared Ember Workbench "Works on" rack at the top of #servers: a gem for each
// host of the server packages. Its source is workbench-works-on.json.
// `node scripts/workbench-works-on/works-on.mjs` writes it, and `--registries` updates the versions.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const CONFIG = new URL('../workbench-works-on.json', import.meta.url)

describe('Ember Workbench Works on rack', () => {
  it('is current, and each entry names a package folder of the repo', async () => {
    assert.ok(existsSync(CONFIG), 'workbench-works-on.json is missing')
    const { check } = await import('./workbench-works-on/works-on.mjs')
    assert.deepEqual(check(ROOT), [])
  })

  it('has each server package of the repo', () => {
    const config = JSON.parse(readFileSync(CONFIG, 'utf8'))
    // Two hosts can name the same package (Rails and Active Record), so compare the folders.
    const paths = new Set(config.shelves.flatMap(shelf => shelf.entries.map(entry => entry.path)))
    assert.deepEqual([...paths].sort(), [
      'packages/server',
      'python/lattice-grid',
      'ruby/lattice-grid',
    ])
  })
})
