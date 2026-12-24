// Writes one copy of the guide's index.html for each Markdown page, at <page>.md.html.
// GitHub Pages serves /guide/a/b.md from a/b.md.html, so a deep link gets a 200 and not the
// 404 fallback.
//
//   node scripts/page-files.mjs <out dir>
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const out = process.argv[2]
if (!out) throw new Error('Usage: node scripts/page-files.mjs <out dir>')

const templates = 'app/templates'
const pages = readdirSync(templates, { recursive: true })
  .filter(file => file.endsWith('.md'))
  .map(file => relative(templates, join(templates, file)))

if (pages.length === 0) throw new Error(`No Markdown pages in ${templates}`)

for (const page of pages) {
  const target = join(out, `${page}.html`)
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(join(out, 'index.html'), target)
}
console.log(`page-files: ${pages.length} pages in ${out}`)
