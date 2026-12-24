// Checks on `pnpm site:highlight` (scripts/site-highlight.mjs). The landing page must be the output
// of the script, so a changed block is highlighted again. Prettier can put the attribute of a
// `<pre>` on a line of its own, and the script must still find the block.
// Run with `node --test scripts/*.test.mjs`.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { highlightPage } from './site-highlight.mjs'

const page = join(new URL('..', import.meta.url).pathname, 'docs', 'site', 'index.html')

/** The text of an HTML fragment: no tags, and the entities that Shiki and the page use decoded. */
const text = fragment =>
  fragment
    .replace(/<[^>]+>/g, '')
    .replace(/&#x3C;|&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x26;|&amp;/g, '&')

describe('pnpm site:highlight', () => {
  it('highlights a block from its text, and gives the same block when it runs again', async () => {
    const plain = '<pre data-lang="bash"><code>pnpm add a &amp;&amp; echo &lt;b&gt;</code></pre>'
    const once = await highlightPage(plain)
    assert.match(once, /^<pre data-lang="bash"><code><span class="line"><span style="color:#/)
    assert.equal(text(once), 'pnpm add a && echo <b>')
    assert.equal(await highlightPage(once), once)
  })

  it('finds a block after Prettier puts its attribute on a line of its own', async () => {
    const wrapped = '<pre\n  data-lang="css"\n><code>.a { color: red; }</code></pre>'
    const once = await highlightPage(wrapped)
    assert.match(once, /^<pre\n {2}data-lang="css"\n><code><span class="line"><span style="color:#/)
    assert.equal(text(once), '.a { color: red; }')
    assert.equal(await highlightPage(once), once)
  })

  it('keeps a `$` of the code as it is', async () => {
    const shell = '<pre data-lang="bash"><code>echo "$\'" $&amp; $1</code></pre>'
    assert.equal(text(await highlightPage(shell)), 'echo "$\'" $& $1')
  })

  it('leaves a <pre> with no data-lang as it is', async () => {
    const plain = '<pre><code>plain</code></pre>'
    assert.equal(await highlightPage(plain), plain)
  })

  it('is the page that it writes, so a changed block is highlighted again', async () => {
    const html = readFileSync(page, 'utf8')
    assert.equal(await highlightPage(html), html)
  })
})
