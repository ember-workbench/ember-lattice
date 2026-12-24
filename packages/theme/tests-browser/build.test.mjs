// build.mjs and the browser tests. node --test runs the test files at the same time, and each
// file builds dist/lattice.css before it opens a page. So a build must replace the file in one
// step: a write in place lets a page of another file read an empty or a half-written file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { linkSync, readFileSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const build = join(root, 'build.mjs')
const css = join(root, 'dist/lattice.css')

test('build.mjs replaces dist/lattice.css in one step, so a page never reads a half-written file', () => {
  execFileSync(process.execPath, [build])
  // A second name for the file that is there now. A write in place changes that file, and keeps
  // its inode. A rename puts a new file at the path, and the old file stays whole.
  const before = join(root, `dist/before-${process.pid}.css`)
  linkSync(css, before)
  try {
    const old = readFileSync(before, 'utf8')
    execFileSync(process.execPath, [build])
    assert.notEqual(
      statSync(css).ino,
      statSync(before).ino,
      'the build puts a new file at the path',
    )
    assert.equal(readFileSync(before, 'utf8'), old, 'the old file stays whole')
    assert.ok(readFileSync(css, 'utf8').includes('.lt-grid-root'), 'the new file has the CSS')
  } finally {
    rmSync(before, { force: true })
  }
})
