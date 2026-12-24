// Checks on the landing page in docs/site. It runs in `pnpm test`, with no build: the static
// checks hold the page to the repository (sections, links, the parity totals, the install
// commands), and the browser checks serve the page on the loopback interface, block every other
// request, and run axe in light and dark mode at desktop and phone width.
// `pnpm site:check` checks the built site (guide, stories, Joinery tokens) after `pnpm site:build`.
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import { chromium } from 'playwright'
import { SITE_CSS_DIR, SITE_CSS_FILES, copySiteCss, joineryCssDir } from './site-css.mjs'
import { BUILT, attributes, checkSite, guidePages, localLinks, serve } from './site-links.mjs'

const root = new URL('..', import.meta.url).pathname
const site = join(root, 'docs', 'site')
const html = readFileSync(join(site, 'index.html'), 'utf8')
/**
 * The top sections of a page with an id, as [open tag, id, body]. A section can hold sections
 * (the panels of the Works on rack in #servers), so the body ends at the close tag of its level.
 */
function topSections(page) {
  const found = []
  let depth = 0
  let open
  for (const tag of page.matchAll(/<(\/?)section\b[^>]*>/g)) {
    if (!tag[1] && depth++ === 0) open = tag
    if (tag[1] && --depth === 0) {
      const id = /^<section id="([^"]+)"/.exec(open[0])?.[1]
      if (id) found.push([open[0], id, page.slice(open.index + open[0].length, tag.index)])
    }
  }
  return found
}
const sections = topSections(html)
const section = id => sections.find(([, name]) => name === id)?.[2] ?? ''
const templates = join(root, 'docs-app', 'app', 'templates')
/** The text of an HTML fragment: no tags, and the entities that the page uses decoded. */
const text = fragment =>
  fragment
    .replace(/<[^>]+>/g, '')
    .replace(/&#x3C;|&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')

describe('docs/site page', () => {
  it('leads with what Lattice shows, and is not the old redirect', () => {
    assert.match(
      html,
      /<h1>[\s\S]*Lists, tables, boards and sheets[\s\S]*from one engine[\s\S]*<\/h1>/,
    )
    assert.doesNotMatch(html, /http-equiv="refresh"/)
  })

  it('has each section, in its order', () => {
    assert.deepEqual(
      sections.map(([, id]) => id),
      [
        'surfaces',
        'template',
        'parity',
        'servers',
        'sheet',
        'themes',
        'accessibility',
        'performance',
        'install',
        'siblings',
      ],
    )
  })

  for (const [, id, body] of sections) {
    it(`#${id}: its heading links to itself`, () => {
      const heading = body.match(/<h2[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? ''
      assert.match(heading, new RegExp(`<a[^>]*href="#${id}"`))
    })
  }

  it('links within the page only to ids it has, and has no id two times', () => {
    const ids = attributes(html, 'id')
    assert.deepEqual(
      ids.filter((id, index) => ids.indexOf(id) !== index),
      [],
    )
    for (const href of attributes(html, 'href').filter(href => href.startsWith('#'))) {
      assert.ok(ids.includes(href.slice(1)), `${href} is not on the page`)
    }
  })

  it('has the meta for search and link previews', () => {
    assert.match(html, /<link\s+rel="canonical"\s+href="https:\/\/ember-workbench\.dev\/lattice\/"/)
    assert.match(html, /<meta\s+name="description"\s+content="[^"]{50,}"/)
    assert.match(
      html,
      /<meta\s+property="og:image"\s+content="https:\/\/ember-workbench\.dev\/lattice\/social-card\.png"/,
    )
    assert.match(html, /<meta\s+name="twitter:card"\s+content="summary_large_image"/)
    assert.match(html, /<link\s+rel="icon"\s+href="favicon\.svg"\s+type="image\/svg\+xml"/)
  })

  it('shows the parity totals of the matrix in the guide', () => {
    const matrix = readFileSync(join(templates, 'migrate', 'parity-matrix.md'), 'utf8')
    const total = status => matrix.match(new RegExp(`^\\| ${status} +\\| (\\d+) +\\|$`, 'm'))[1]
    const parity = section('parity')
    assert.match(parity, new RegExp(`<strong data-parity="done">${total('done')}</strong>`))
    assert.match(parity, new RegExp(`<strong data-parity="all">${total('all')}</strong>`))
    assert.match(parity, /href="guide\/migrate\/parity-matrix\.md"/)
  })

  it('shows the install commands of the installation page', () => {
    const page = readFileSync(join(templates, 'start', 'installation.md'), 'utf8')
    const install = section('install')
    for (const line of page
      .match(/```bash\n([\s\S]*?)```/)[1]
      .trim()
      .split('\n')) {
      assert.ok(text(install).includes(line), `#install does not show: ${line}`)
    }
    for (const line of page
      .match(/```css\n([\s\S]*?)```/)[1]
      .trim()
      .split('\n')) {
      assert.ok(text(install).includes(line), line)
    }
  })

  it('names the three servers and the three collab sockets', () => {
    const servers = section('servers')
    for (const name of ['@ember-lattice/server', 'lattice-grid', 'Kysely', 'ActiveRecord']) {
      assert.ok(servers.includes(name), name)
    }
    assert.match(servers, /SQLAlchemy/)
  })
})

describe('docs/site links and files', () => {
  const links = localLinks(html)

  it('links the guide, the stories, the demos, the API and llms.txt', () => {
    for (const url of [
      'guide/',
      'stories/',
      'guide/demos/index.md',
      'guide/reference/index.md',
      'llms.txt',
    ]) {
      assert.ok(links.includes(url), url)
    }
  })

  it('links only guide pages that docs-app has', () => {
    const pages = guidePages(templates)
    for (const url of links.filter(url => url.startsWith('guide/') && url !== 'guide/')) {
      const page = url.slice('guide/'.length).split('#')[0]
      assert.ok(pages.has(page), `${url}: no page in docs-app/app/templates`)
    }
  })

  it('loads files that are in docs/site, or that the Pages build puts there', () => {
    for (const url of links.filter(url => !BUILT.some(prefix => url.startsWith(prefix)))) {
      assert.ok(existsSync(join(site, url.split('#')[0])), `docs/site/${url} is missing`)
    }
  })

  it("loads Joinery's CSS from where `pnpm site:css` copies it, after site.css", () => {
    assert.equal(SITE_CSS_DIR, 'docs/site/joinery')
    const at = file => html.indexOf(`href="${file}"`)
    assert.ok(at('site.css') !== -1 && at('site.css') < at('joinery/tokens.css'))
    assert.ok(at('joinery/tokens.css') < at('joinery/joinery.css'))
    assert.match(readFileSync(join(site, 'site.css'), 'utf8'), /^@layer site-base, joinery;$/m)
  })

  it("uses only the jn- classes that Joinery's CSS has, and the Joinery parts of the page", () => {
    const css = SITE_CSS_FILES.map(file => readFileSync(join(joineryCssDir(), file), 'utf8')).join(
      '\n',
    )
    const classes = new Set(
      attributes(html, 'class')
        .flatMap(value => value.split(/\s+/))
        .filter(name => name.startsWith('jn-')),
    )
    for (const part of ['jn-button', 'jn-card', 'jn-table', 'jn-tabs', 'jn-badge']) {
      assert.ok(classes.has(part), `the page has no ${part}`)
    }
    for (const name of classes)
      assert.ok(css.includes(`.${name}`), `${name} is not in Joinery's CSS`)
  })

  it('uses the logo and favicon of the guide, so the guide and the site match', () => {
    for (const file of ['logo.svg', 'favicon.svg']) {
      assert.equal(
        readFileSync(join(site, file), 'utf8'),
        readFileSync(join(root, 'docs-app', 'public', file), 'utf8'),
        file,
      )
    }
  })

  it('gives the guide the accent of the site and the gem, in light and dark mode', () => {
    const accent = css => [...css.matchAll(/--(?:g|site)-accent:\s*(#[0-9a-f]{6})/g)].map(m => m[1])
    const guide = accent(readFileSync(join(root, 'docs-app', 'app', 'styles', 'app.css'), 'utf8'))
    const page = accent(readFileSync(join(site, 'site.css'), 'utf8'))
    assert.deepEqual(page, ['#a21caf', '#f0abfc'])
    // The guide has the light value, then the dark value two times (the media query and the
    // data attribute).
    assert.deepEqual(guide, ['#a21caf', '#f0abfc', '#f0abfc'])
  })

  it('llms.txt names the packages and links the guide', () => {
    const llms = readFileSync(join(site, 'llms.txt'), 'utf8')
    assert.match(llms, /^# Lattice$/m)
    assert.match(llms, /https:\/\/ember-workbench\.dev\/lattice\/guide\//)
    assert.match(llms, /@ember-lattice\/core/)
  })

  it('shows the first grid in the template form, as the guide does (ADR 0028)', () => {
    const snippet = section('install').match(
      /The first grid<\/p>\s*<pre[^>]*><code[^>]*>([\s\S]*?)<\/code>/,
    )
    assert.ok(snippet, 'the install section has the first grid')
    assert.match(text(snippet[1]), /LatticeGrid @data=\{\{orders\}\}/)
    assert.match(text(snippet[1]), /<g\.Column @id='customer'/)
    assert.doesNotMatch(text(snippet[1]), /constructTable/)
  })

  it('highlights each code block with Shiki in the page, so no script loads from off the page', () => {
    const blocks = [...html.matchAll(/<pre([^>]*)><code[^>]*>([\s\S]*?)<\/code><\/pre>/g)]
    assert.ok(blocks.length >= 5)
    for (const [, attrs, body] of blocks) {
      assert.match(attrs, /data-lang="[\w-]+"/, 'each code block names its language')
      assert.match(body, /<span style="color:#[0-9a-fA-F]{6}">/, text(body).slice(0, 40))
    }
  })

  it('#template sells the template form, and sends the engine form to the Engine API page', () => {
    const body = section('template')
    assert.match(body, /The template is the configuration/)
    assert.match(text(body), /<:columns as \|g\|>/)
    assert.match(text(body), /<:cell as \|c\|>/)
    assert.doesNotMatch(body, /constructTable\(/)
    assert.match(body, /href="guide\/features\/engine-api\.md"/)
    assert.match(html, /<a href="#template">/, 'the site nav links the section')
  })

  it('llms.txt teaches the template form first, and the engine form only for generated columns', () => {
    const llms = readFileSync(join(site, 'llms.txt'), 'utf8')
    const rules = llms
      .slice(llms.indexOf('## Rules'))
      .split(/\n(?=\d+\. )/)
      .slice(1)
    assert.match(rules[0], /LatticeGrid @data/)
    assert.match(rules[0], /g\.Column/)
    for (const rule of rules.filter(r => r.includes('constructTable'))) {
      assert.match(rule, /generated columns/, `this rule names constructTable: ${rule}`)
    }
  })
})

describe('scripts/site-links.mjs', () => {
  function fixture(files) {
    const dir = mkdtempSync(join(tmpdir(), 'site-links-'))
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(dir, file, '..'), { recursive: true })
      writeFileSync(join(dir, file), text)
    }
    return dir
  }

  it('reports a link to a file that is not there, and a guide page that docs-app does not have', () => {
    const dir = fixture({
      'index.html':
        '<a href="logo.svg"></a><a href="gone.png"></a><a href="guide/a/b.md"></a><a href="guide/x.md"></a><a href="stories/"></a><a href="https://x.dev/"></a><a href="#top"></a><pre><a href="in-code.txt"></a></pre>',
      'logo.svg': '',
      'guide/index.html': '',
      'stories/index.html': '',
    })
    const pages = new Set(['a/b.md'])
    assert.deepEqual(checkSite(dir, pages), [
      'gone.png: docs/site/gone.png is missing',
      'guide/x.md: no guide page x.md',
    ])
  })

  it('reports a built part that is not there', () => {
    const dir = fixture({ 'index.html': '<a href="stories/"></a>' })
    assert.deepEqual(checkSite(dir, new Set()), [
      'stories/: docs/site/stories/index.html is missing',
    ])
  })

  it('passes on the real page, with the built parts faked', () => {
    const pages = guidePages(templates)
    const problems = checkSite(site, pages, { built: () => true })
    assert.deepEqual(problems, [])
  })
})

describe('scripts/site-css.mjs', () => {
  it('copies tokens.css and joinery.css into docs/site/joinery, and replaces what was there', () => {
    const repo = mkdtempSync(join(tmpdir(), 'site-repo-'))
    const source = mkdtempSync(join(tmpdir(), 'site-css-'))
    writeFileSync(join(source, 'tokens.css'), '/* tokens */')
    writeFileSync(join(source, 'joinery.css'), '/* joinery */')
    const out = join(repo, SITE_CSS_DIR)
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'gone.css'), '')
    assert.deepEqual(copySiteCss(repo, source), [
      'docs/site/joinery/tokens.css',
      'docs/site/joinery/joinery.css',
    ])
    assert.deepEqual(readdirSync(out).sort(), ['joinery.css', 'tokens.css'])
  })

  it('fails, and says what to do, when the file is missing', () => {
    const repo = mkdtempSync(join(tmpdir(), 'site-repo-'))
    const empty = mkdtempSync(join(tmpdir(), 'site-css-'))
    assert.throws(() => copySiteCss(repo, empty), /tokens\.css is missing.*pnpm install/)
  })

  it('finds the Joinery tokens through the package exports', () => {
    for (const file of SITE_CSS_FILES) assert.ok(existsSync(join(joineryCssDir(), file)), file)
  })
})

// ---- in a browser ---------------------------------------------------------------------------

const axeSource = readFileSync(
  createRequire(join(root, 'test-app', 'package.json')).resolve('axe-core/axe.min.js'),
  'utf8',
)
const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com'])
// The shared Ember Workbench footer loads its gems and the photo of the holder from here.
const WORKBENCH_IMAGES = 'https://ember-workbench.dev/images/'

describe('docs/site in a browser', () => {
  let browser
  let served

  before(async () => {
    served = await serve(site, { mounts: { 'joinery/': joineryCssDir() } })
    browser = await chromium.launch()
  })

  after(async () => {
    await browser?.close()
    served?.server.close()
  })

  /** Opens the page. Each request off the loopback interface is noted, then blocked. */
  async function open(options) {
    const context = await browser.newContext(options)
    const page = await context.newPage()
    const external = []
    const errors = []
    const missing = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => response.status() >= 400 && missing.push(response.url()))
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.hostname === '127.0.0.1') return route.continue()
      if (!url.href.startsWith(WORKBENCH_IMAGES)) external.push(url.hostname)
      return route.abort()
    })
    await page.goto(`${served.url}lattice/`)
    return { context, page, external, errors, missing }
  }

  async function audit(page) {
    await page.addScriptTag({ content: axeSource })
    const result = await page.evaluate(() =>
      globalThis.axe.run(globalThis.document, {
        runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'],
      }),
    )
    return result.violations.map(
      violation =>
        `${violation.id}: ${violation.nodes.map(node => node.target.join(' ')).join(', ')}`,
    )
  }

  for (const colorScheme of ['light', 'dark']) {
    for (const [name, viewport] of [
      ['desktop', { width: 1280, height: 800 }],
      ['phone', { width: 375, height: 740 }],
    ]) {
      it(`${colorScheme}, ${name}: no axe violation, no horizontal scroll, no request off the page`, async () => {
        const { context, page, external, errors, missing } = await open({ colorScheme, viewport })
        assert.equal(
          await page.evaluate(() => globalThis.document.documentElement.classList.contains('dark')),
          colorScheme === 'dark',
        )
        assert.deepEqual(await audit(page), [])
        // Each tab of the preview, too.
        for (const tab of ['list', 'board', 'sheet']) {
          await page.click(`#view-tab-${tab}`)
          assert.deepEqual(await audit(page), [], tab)
        }
        assert.ok(
          await page.evaluate(
            () => globalThis.document.documentElement.scrollWidth <= globalThis.window.innerWidth,
          ),
          'the page scrolls sideways',
        )
        assert.deepEqual(errors, [])
        assert.deepEqual(missing, [])
        assert.deepEqual(
          external.filter(host => !FONT_HOSTS.has(host)),
          [],
        )
        await context.close()
      })
    }
  }

  it('the preview tabs follow the APG tabs pattern: arrows move, one tab stop', async () => {
    const { context, page } = await open({ colorScheme: 'light' })
    const selected = () =>
      page.$$eval('[role="tab"]', tabs =>
        tabs.filter(tab => tab.getAttribute('aria-selected') === 'true').map(tab => tab.id),
      )
    assert.deepEqual(await selected(), ['view-tab-table'])
    assert.equal(await page.locator('#view-table').isVisible(), true)
    await page.focus('#view-tab-table')
    await page.keyboard.press('ArrowRight')
    assert.deepEqual(await selected(), ['view-tab-list'])
    assert.equal(await page.evaluate(() => globalThis.document.activeElement.id), 'view-tab-list')
    assert.equal(await page.locator('#view-table').isVisible(), false)
    assert.equal(await page.locator('#view-list').isVisible(), true)
    await page.keyboard.press('End')
    assert.deepEqual(await selected(), ['view-tab-sheet'])
    await page.keyboard.press('ArrowRight')
    assert.deepEqual(await selected(), ['view-tab-table'])
    assert.deepEqual(
      await page.$$eval('[role="tab"]', tabs => tabs.map(tab => tab.tabIndex)),
      [0, -1, -1, -1],
    )
    await context.close()
  })

  it('the scheme button switches light and dark mode, and keeps the choice', async () => {
    const { context, page } = await open({ colorScheme: 'light' })
    await page.click('[data-site-scheme-toggle]')
    const dark = () =>
      page.evaluate(() => globalThis.document.documentElement.classList.contains('dark'))
    assert.ok(await dark())
    assert.equal(await page.getAttribute('[data-site-scheme-toggle]', 'aria-pressed'), 'true')
    await page.reload()
    assert.ok(await dark())
    await context.close()
  })
})
