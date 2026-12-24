// Layout facts in Chromium, Firefox and WebKit: the checks that ADR 0003 (scaled scroll) and
// ADR 0004 (pinned columns, RTL) need from real browsers. The script builds nothing. It serves
// the repository root over HTTP and opens the theme fixture (packages/theme/fixtures/grid.html),
// so packages/theme/dist/lattice.css must exist first.
//
// The file is in scripts/ for the lint config, but it is not a *.test.mjs, so `pnpm test` does not
// run it. Run it with `node --test scripts/browser-checks.mjs`.
//
// BROWSERS=firefox selects the browsers (default: all three). Each browser writes its results
// to browser-checks/out/<browser>.json.
/* global document, window, requestAnimationFrame -- page.evaluate runs these in the page. */
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as playwright from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const out = join(root, 'browser-checks', 'out')
const names = (process.env.BROWSERS ?? 'chromium,firefox,webkit').split(',')
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' }
// ADR 0003: the sizer is never taller than SAFE_MAX.
const SAFE_MAX = 10_000_000

let server
let origin
before(async () => {
  server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
    try {
      if (path.includes('..')) throw new Error('outside the root')
      const body = readFileSync(join(root, path))
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' })
      res.end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  origin = `http://127.0.0.1:${server.address().port}`
})
after(() => server?.close())

const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1, `${what}: ${a} vs ${b}`)

for (const name of names) {
  describe(name, () => {
    let browser
    const results = {}
    before(async () => {
      browser = await playwright[name].launch()
      Object.assign(results, { browser: name, version: browser.version(), os: process.platform })
    })
    after(async () => {
      if (!browser) return
      await browser.close()
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, `${name}.json`), `${JSON.stringify(results, null, 2)}\n`)
      console.log(JSON.stringify(results))
    })

    async function grid(dir) {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
      await page.goto(`${origin}/packages/theme/fixtures/grid.html?dir=${dir}`)
      await page.waitForFunction(() => window.fixtureReady)
      return page
    }

    for (const dir of ['ltr', 'rtl']) {
      test(`pinned cells stay at both edges after a horizontal scroll (${dir})`, async () => {
        const page = await grid(dir)
        const r = await page.evaluate(async dir => {
          const s = document.querySelector('.lt-scroller')
          const rect = sel => document.querySelector(sel).getBoundingClientRect()
          const middle = '.lt-body .lt-row [data-column-id="c3"]'
          const before = rect(middle).left
          // The spec value is negative toward the inline end in RTL. An old engine uses positive.
          s.scrollLeft = dir === 'rtl' ? -800 : 800
          if (dir === 'rtl' && s.scrollLeft === 0) s.scrollLeft = 800
          await new Promise(requestAnimationFrame)
          await new Promise(requestAnimationFrame)
          const box = s.getBoundingClientRect()
          const left = box.left + s.clientLeft
          return {
            scrollLeft: s.scrollLeft,
            moved: Math.abs(rect(middle).left - before),
            v: { left, right: left + s.clientWidth },
            startBody: rect('.lt-body .lt-row [data-column-id="select"]'),
            startHeader: rect('.lt-header-row [data-column-id="select"]'),
            second: rect('.lt-body .lt-row [data-column-id="id"]'),
            endBody: rect('.lt-body .lt-row [data-column-id="total"]'),
            endHeader: rect('.lt-header-row [data-column-id="total"]'),
          }
        }, dir)
        results[`scrollLeft_${dir}`] = r.scrollLeft
        // Without a real scroll, the edge checks below pass with no proof.
        near(r.moved, 800, 'the middle columns moved')
        assert.equal(Math.abs(r.scrollLeft), 800)
        const [start, end] = dir === 'ltr' ? ['left', 'right'] : ['right', 'left']
        const inward = dir === 'ltr' ? 120 : -120
        near(r.startBody[start], r.v[start], 'start body')
        near(r.startHeader[start], r.v[start], 'start header')
        near(r.second[start], r.v[start] + inward, 'second start-pinned cell')
        near(r.endBody[end], r.v[end], 'end body')
        near(r.endHeader[end], r.v[end], 'end header')
        results[`sticky_pinned_${dir}`] = true
        await page.close()
      })
    }

    test('scrollLeft is negative toward the inline end in RTL', () => {
      assert.ok(results.scrollLeft_rtl < 0, `scrollLeft is ${results.scrollLeft_rtl}`)
    })

    test('the header stays at the top after a vertical scroll to the end', async () => {
      const page = await grid('ltr')
      const r = await page.evaluate(async () => {
        const s = document.querySelector('.lt-scroller')
        s.scrollTop = s.scrollHeight
        await new Promise(requestAnimationFrame)
        const top = s.getBoundingClientRect().top + s.clientTop
        const rows = document.querySelectorAll('.lt-header-row')
        return {
          scrollTop: s.scrollTop,
          top,
          group: rows[0].getBoundingClientRect().top,
          leaf: rows[1].getBoundingClientRect().top,
          height: rows[0].getBoundingClientRect().height,
        }
      })
      assert.ok(r.scrollTop > 0, 'the grid scrolled')
      near(r.group, r.top, 'group header row')
      near(r.leaf, r.top + r.height, 'leaf header row')
      results.sticky_header = true
      await page.close()
    })

    test('a scroller keeps a sizer of SAFE_MAX, and the height cap is above it', async () => {
      const page = await browser.newPage()
      const r = await page.evaluate(safeMax => {
        const s = document.createElement('div')
        s.style.cssText = 'height: 300px; overflow: auto'
        const sizer = document.createElement('div')
        s.append(sizer)
        document.body.append(s)
        const holds = h => {
          sizer.style.height = `${h}px`
          return Math.abs(s.scrollHeight - h) <= 1
        }
        // The largest whole-pixel height that the element keeps, by binary search.
        let lo = 1_000_000
        let hi = 1_000_000_000
        while (hi - lo > 1) {
          const mid = Math.floor((lo + hi) / 2)
          if (holds(mid)) lo = mid
          else hi = mid
        }
        const safe = holds(safeMax)
        // ADR 0003 item 2: a scrollTop write near SAFE_MAX reads back within 1 px.
        const target = safeMax - 300 - 12_345
        s.scrollTop = target
        return { cap: lo, safe, scrollTopError: Math.abs(s.scrollTop - target) }
      }, SAFE_MAX)
      Object.assign(results, {
        height_cap: r.cap,
        safe_max_holds: r.safe,
        scrollTop_error: r.scrollTopError,
      })
      assert.ok(r.safe, 'a sizer of 10M px keeps its height')
      assert.ok(r.cap > SAFE_MAX, `the cap is ${r.cap}`)
      assert.ok(r.scrollTopError <= 1, `scrollTop error ${r.scrollTopError}`)
      await page.close()
    })

    // A grid with cell ranges: a mouse drag selects cells, not page text. The editor text stays
    // selectable. The fixture is packages/theme/fixtures/editing.html.
    test('a range drag selects no page text; a drag in the editor selects its text', async () => {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
      await page.goto(`${origin}/packages/theme/fixtures/editing.html`)
      await page.waitForFunction(() => window.fixtureReady)
      const middle = async sel => {
        const box = await page.locator(sel).boundingBox()
        return [box.x + box.width / 2, box.y + box.height / 2]
      }
      const drag = async (from, to) => {
        await page.mouse.move(...from)
        await page.mouse.down()
        await page.mouse.move(...to, { steps: 10 })
        await page.mouse.up()
      }
      const cell = (row, col) => `[data-row-id="r${row}"] .lt-cell[aria-colindex="${col}"]`
      const header = col => `.lt-header-cell[aria-colindex="${col}"]`
      const pageText = () => page.evaluate(() => window.getSelection().toString())
      // The editor drag. The facts tell why a drag selects no text: the element at the press
      // point, the focus and the user-select of the input.
      const input = await page.locator('.lt-editor input').boundingBox()
      const y = input.y + input.height / 2
      // The press is in the middle of the input. At 4 px from its edge, WebKit hits the editor box.
      await drag([input.x + input.width / 2, y], [input.x + 2, y])
      const editor = await page.evaluate(
        ([x, y]) => {
          const field = document.querySelector('.lt-editor input')
          const style = window.getComputedStyle(field)
          return {
            text: field.value.slice(field.selectionStart, field.selectionEnd),
            at: document.elementFromPoint(x, y)?.className ?? null,
            focused: document.activeElement === field,
            range: [field.selectionStart, field.selectionEnd],
            height: field.getBoundingClientRect().height,
            userSelect: style.userSelect || style.webkitUserSelect,
          }
        },
        [input.x + input.width / 2, y],
      )
      // A new page for the range drags: the focused input keeps its selection in getSelection().
      await page.goto(`${origin}/packages/theme/fixtures/editing.html?noeditor`)
      await page.waitForFunction(() => window.fixtureReady)
      await drag(await middle(cell(0, 2)), await middle(cell(3, 5)))
      const cells = await pageText()
      await drag(await middle(header(2)), await middle(header(5)))
      const headers = await pageText()
      Object.assign(results, { range_drag_text: cells, header_drag_text: headers, editor })
      assert.equal(cells, '', 'a cell drag')
      assert.equal(headers, '', 'a header drag')
      assert.ok(editor.text.length > 3, `the editor drag: ${JSON.stringify(editor)}`)
      await page.close()
    })
  })
}
