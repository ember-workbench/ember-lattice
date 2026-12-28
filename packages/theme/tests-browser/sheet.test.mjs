// The Sheet surface styles (ADR 0017) on fixtures/sheet.html: the text contrast of the bar, the
// tabs, the note box, the function help and the peer label, a pinned merge, and the cell markers.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { contrast } from './contrast.mjs'
import { assertContrast, open, rect, root, style } from './page.mjs'

const cell = (row, col) => `.lt-body .lt-row[data-row-id="${row}"] > [data-column-id="${col}"]`

describe('sheet', () => {
  for (const mode of ['light', 'dark']) {
    test(`all text has 4.5:1 contrast (${mode})`, async t => {
      const page = await open('sheet', mode === 'dark' ? 'dark' : '')
      await assertContrast(t, page, 10)
      await page.close()
    })
  }

  test('a merge is a real span: the pinned anchor cell covers its cells', async () => {
    const page = await open('sheet')
    const anchor = await rect(page, cell('r1', 'c1'))
    const below = await rect(page, `.lt-body .lt-row[data-row-id="r2"] > [data-column-id="c3"]`)
    const right = await rect(page, cell('r1', 'c3'))
    assert.ok(Math.abs(anchor.right - right.left) < 1.5, `${anchor.right} vs ${right.left}`)
    assert.ok(Math.abs(anchor.bottom - below.bottom) < 1.5, `${anchor.bottom} vs ${below.bottom}`)
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('[data-column-id]')?.dataset.columnId,
      [right.left - 10, below.top + 10],
    )
    assert.equal(hit, 'c1', 'the anchor is over the covered cells')
    await page.close()
  })

  test('the CSS has no merge box rule: the sheet uses real spans', () => {
    const css = readFileSync(join(root, 'dist/lattice.css'), 'utf8')
    assert.doesNotMatch(css, /lt-sheet-merge/)
  })

  test('the function help list is a popup list with a marked option', async () => {
    const page = await open('sheet')
    const list = await style(page, '.lt-sheet-help')
    assert.equal(list['list-style-type'], 'none')
    assert.equal(list['margin-top'], '0px')
    assert.equal(list.position, 'absolute')
    const active = await style(page, '.lt-sheet-fn[aria-selected="true"]')
    const other = await style(page, '.lt-sheet-fn[aria-selected="false"]')
    assert.notEqual(active['background-color'], other['background-color'])
    await page.close()
  })

  test('each ref color is 4.5:1 on the background, and a pending ref has a dashed line', async () => {
    for (const mode of ['', 'dark']) {
      const page = await open('sheet', mode)
      const bg = (await style(page, 'body'))['background-color']
      for (const n of [1, 2, 3, 4]) {
        const { color } = await style(page, `.lt-sheet-refs [data-ref="${n}"]`)
        assert.ok((await contrast(page, color, bg)) >= 4.5, `ref ${n} ${mode}`)
      }
      const mark = await style(page, `${cell('r3', 'c2')} .lt-sheet-cell`, '::after')
      assert.equal(mark['border-top-style'], 'dashed')
      assert.equal(mark['border-top-width'], '2px')
      await page.close()
    }
  })

  test('the colored copy is over the text of the input, and gets no events', async () => {
    const page = await open('sheet')
    const input = await style(page, '.lt-sheet-field > input')
    assert.match(input['-webkit-text-fill-color'], /, 0\)$/)
    const copy = await style(page, '.lt-sheet-refs')
    assert.equal(copy['pointer-events'], 'none')
    await page.close()
    const forced = await open('sheet', '', { forcedColors: 'active' })
    assert.equal((await style(forced, '.lt-sheet-refs')).visibility, 'hidden')
    await forced.close()
  })

  test('the note and invalid markers and the peer ring show', async () => {
    const page = await open('sheet')
    // The grid draws the note mark (contract section 11), not the sheet cell.
    const note = await style(page, cell('r1', 'c3'), '::after')
    assert.equal(note.content, '""')
    const old = await style(page, `${cell('r1', 'c3')} .lt-sheet-cell`, '::after')
    assert.equal(old.content, 'none', 'no second mark')
    const invalid = await style(page, `${cell('r2', 'c3')} .lt-sheet-cell`, '::before')
    assert.equal(invalid.content, '""')
    const peer = await style(page, `${cell('r2', 'c3')} .lt-sheet-cell`)
    assert.match(peer['box-shadow'], /inset/)
    await page.close()
  })
})
