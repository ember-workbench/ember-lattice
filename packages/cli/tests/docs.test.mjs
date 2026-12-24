// The guide, the landing page and the READMEs agree with the CLI: each `npx ember-lattice add`
// names components that the CLI has, the guide page names each option, and the "Created" lines
// that the guide and the site show are the real output of `add grid`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildRegistry } from '../lib/build-registry.mjs'
import { run } from '../lib/copy.mjs'

const pkg = fileURLToPath(new URL('..', import.meta.url))
const root = join(pkg, '..', '..')
const templates = join(root, 'docs-app', 'app', 'templates')
const outDir = mkdtempSync(join(tmpdir(), 'lattice-docs-registry-'))
const manifest = buildRegistry({ configFile: join(pkg, 'copy.config.json'), outDir })

/** The text of an HTML fragment: no tags, and the entities that the page uses decoded. */
const text = html =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&#x3C;|&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x26;|&amp;/g, '&')

const read = file => readFileSync(join(root, file), 'utf8')
const guidePages = readdirSync(templates, { recursive: true })
  .map(String)
  .filter(file => file.endsWith('.md'))
const copyPage = read('docs-app/app/templates/start/copy.md')

/** Each text that a user reads, by its file. */
const docs = {
  ...Object.fromEntries(
    guidePages.map(file => [
      `docs-app/app/templates/${file}`,
      readFileSync(join(templates, file), 'utf8'),
    ]),
  ),
  // Each code element ends a line, so a command in the text ends where its code ends.
  'docs/site/index.html': text(read('docs/site/index.html').replace(/<\/code>/g, '\n')),
  'docs/site/llms.txt': read('docs/site/llms.txt'),
  'README.md': read('README.md'),
  'packages/cli/README.md': read('packages/cli/README.md'),
}

/** The names in each `npx ember-lattice add` command: no flags, files, placeholders or comments. */
const copyCommands = source =>
  [...source.matchAll(/npx ember-lattice(?:@[\w.-]+)? add ([^\n`<]*)/g)].map(match =>
    match[1]
      .replace(/#.*/, '')
      .split(/\s+/)
      .filter(arg => /^[a-z][a-z-]*$/.test(arg)),
  )

/** The real output of `add <name>` into an empty app: its "Created" lines. */
async function created(name) {
  const cwd = mkdtempSync(join(tmpdir(), 'lattice-docs-app-'))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ name: 'my-app' }))
  const out = []
  await run(['add', name], {
    cwd,
    registryDir: outDir,
    isTTY: false,
    stdout: line => out.push(line),
    stderr: () => {},
    install: () => {},
  })
  return out.join('').match(/^Created .+$/gm)
}

test('the guide has the "Copy the source" page in the start group, after the installation', () => {
  const { order } = JSON.parse(read('docs-app/app/templates/start/meta.json'))
  assert.deepEqual(order.slice(order.indexOf('installation')), ['installation', 'copy'])
  assert.match(copyPage, /^# Copy the source$/m)
})

test('each copy command names components that the CLI has', () => {
  let commands = 0
  for (const [file, source] of Object.entries(docs)) {
    for (const names of copyCommands(source)) {
      commands++
      for (const name of names) assert.ok(manifest.items[name], `${file}: ${name}`)
    }
  }
  assert.ok(copyCommands(copyPage).length >= 3, 'the guide page shows the commands')
  assert.ok(copyCommands(docs['docs/site/index.html']).length >= 3, 'the site shows the commands')
  assert.ok(commands >= 12, `${commands} commands`)
})

test('the guide page names each option of the CLI, and the record file', async () => {
  const out = []
  await run(['--help'], { registryDir: outDir, stdout: line => out.push(line) })
  const options = [...new Set(out.join('').match(/--[a-z-]+/g))]
  assert.ok(options.length >= 9, options.join(' '))
  for (const option of options) assert.ok(copyPage.includes(option), option)
  assert.ok(copyPage.includes(manifest.config), manifest.config)
  assert.ok(copyPage.includes(manifest.path), manifest.path)
})

test('the "Created" lines of the guide and the site are the real output of add grid', async () => {
  const real = await created('grid')
  for (const file of ['docs-app/app/templates/start/copy.md', 'docs/site/index.html']) {
    const shown = docs[file].match(/^(?:Created app\/lattice\/.+\n?)+/gm)
    assert.ok(shown, `${file} shows the output of add grid`)
    for (const block of shown) assert.deepEqual(block.trim().split('\n'), real, file)
  }
})

test('the guide links the copy page from the installation page', () => {
  assert.ok(existsSync(join(templates, 'start', 'copy.md')))
  assert.match(read('docs-app/app/templates/start/installation.md'), /\(\/start\/copy\.md\)/)
})

test('the site shows the copy command in the hero, and links the guide page', () => {
  const html = read('docs/site/index.html')
  const hero = html.slice(html.indexOf('<h1>'), html.indexOf('<section class="preview"'))
  assert.match(hero, /<code>npx ember-lattice add grid<\/code>/)
  assert.match(hero, /class="install-note"/)
  assert.match(html, /<h3>Or copy the source in<\/h3>/)
  assert.match(html, /href="guide\/start\/copy\.md"/)
})

test('llms.txt names the CLI', () => {
  assert.match(docs['docs/site/llms.txt'], /npx ember-lattice add grid/)
})
