#!/usr/bin/env node
// `pnpm site:highlight`: highlights the code blocks of the landing page (docs/site/index.html)
// with Shiki, in the page itself, so that the page loads no highlighter from off the page.
// Each block names its language: `<pre data-lang="css"><code>…</code></pre>`. The script reads
// the text of each block again, so run it after you change a block. A second run changes nothing.
// A `<pre>` with no `data-lang` stays as it is.
//
//   pnpm site:highlight

import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const page = join(repoRoot, 'docs', 'site', 'index.html')

// The code blocks are dark in the two schemes, so one theme: the guide's dark theme, whose
// tokens meet WCAG AA contrast on a dark background.
const THEME = 'github-dark-high-contrast'
// Its colours, as the code colours of the Workbench design (docs-app/app/highlight.ts has the same).
const COLORS = {
  '#f0f3f6': '#ededee',
  '#ff9492': '#cf9bee',
  '#dbb7ff': '#c2a8f2',
  '#addcff': '#7bcf9d',
  '#91cbff': '#8fb7f0',
  '#72f088': '#8fb7f0',
  '#ffb757': '#e6b962',
  '#bdc4cc': '#9da0a6',
}

// Prettier can put the attribute on a line of its own: `<pre\n  data-lang="css"\n>`.
const BLOCK = /(<pre\s+data-lang="([\w-]+)"\s*>)<code>([\s\S]*?)<\/code><\/pre>/g

/** The text of a block: no tags, and the entities that Shiki and the page use decoded. */
const decode = fragment =>
  fragment
    .replace(/<[^>]+>/g, '')
    .replace(/&#x3C;|&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#x26;|&amp;/g, '&')

/** The page with each `<pre data-lang>` block highlighted. */
export async function highlightPage(html) {
  const require = createRequire(join(repoRoot, 'docs-app', 'package.json'))
  const { codeToHtml } = await import(pathToFileURL(require.resolve('shiki')).href)
  const blocks = [...html.matchAll(BLOCK)]
  const highlighted = await Promise.all(
    blocks.map(async ([, open, lang, body]) => {
      const shiki = await codeToHtml(decode(body), {
        lang,
        theme: THEME,
        colorReplacements: COLORS,
      })
      return `${open}<code>${shiki.match(/<code>([\s\S]*)<\/code>/)[1]}</code></pre>`
    }),
  )
  // A function, not a string: a `$` in the code is not a replacement pattern.
  let index = 0
  return html.replace(BLOCK, () => highlighted[index++])
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(page, await highlightPage(readFileSync(page, 'utf8')))
  console.log('docs/site/index.html')
}
