// A range drag selects no page text. The tests use real mouse input on the editing fixture (a
// grid with cell ranges), the sheet fixture (row numbers and column letters) and the grid
// fixture (no cell ranges). The text of the editor and of the formula bar stays selectable.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { open, rect, style } from './page.mjs'

const cell = (row, col) =>
  `.lt-body .lt-row[data-row-id="r${row}"] .lt-cell[aria-colindex="${col + 1}"]`
const header = col => `.lt-header-cell[aria-colindex="${col + 1}"]`

const middle = box => [box.x + box.width / 2, box.y + box.height / 2]

/** A real mouse drag from the middle of one element to the middle of another. */
async function drag(page, from, to) {
  await page.mouse.move(...middle(await rect(page, from)))
  await page.mouse.down()
  await page.mouse.move(...middle(await rect(page, to)), { steps: 10 })
  await page.mouse.up()
}

const pageText = page => page.evaluate(() => getSelection().toString())

describe('a range drag in a grid with cell ranges', () => {
  test('a drag across cells selects no page text', async () => {
    const page = await open('editing', 'noeditor')
    await drag(page, cell(1, 1), cell(5, 4))
    assert.equal(await pageText(page), '')
    await page.close()
  })

  test('a Shift+click selects no page text', async () => {
    const page = await open('editing', 'noeditor')
    await page.mouse.click(...middle(await rect(page, cell(1, 1))))
    await page.keyboard.down('Shift')
    await page.mouse.click(...middle(await rect(page, cell(6, 4))))
    await page.keyboard.up('Shift')
    assert.equal(await pageText(page), '')
    await page.close()
  })

  test('a drag across the column headers selects no page text', async () => {
    const page = await open('editing', 'noeditor')
    await drag(page, header(1), header(4))
    assert.equal(await pageText(page), '')
    await page.close()
  })

  test('a drag of the fill handle selects no page text', async () => {
    const page = await open('editing', 'noeditor')
    await drag(page, '.lt-fill-handle', cell(6, 2))
    assert.equal(await pageText(page), '')
    await page.close()
  })

  test('a drag in the open cell editor selects its text', async () => {
    const page = await open('editing')
    const box = await rect(page, '.lt-editor input')
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + 4, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 4, y, { steps: 10 })
    await page.mouse.up()
    const selected = await page.evaluate(() => {
      const input = document.querySelector('.lt-editor input')
      return input.value.slice(input.selectionStart, input.selectionEnd)
    })
    assert.ok(selected.length > 3, `selected: "${selected}"`)
    await page.close()
  })

  test('a cell and a header have user-select: none', async () => {
    const page = await open('editing', 'noeditor')
    for (const sel of [cell(2, 2), header(2)]) {
      const s = await style(page, sel)
      assert.equal(s['user-select'], 'none', sel)
    }
    await page.close()
  })
})

describe('a range drag in the sheet', () => {
  const sheetCell = (row, col) =>
    `.lt-body .lt-row[data-row-id="${row}"] > [data-column-id="${col}"]`

  test('a drag across the row numbers selects no page text', async () => {
    const page = await open('sheet')
    await drag(page, sheetCell('r1', ':row'), sheetCell('r3', ':row'))
    assert.equal(await pageText(page), '')
    await page.close()
  })

  test('a drag across the column letters selects no page text', async () => {
    const page = await open('sheet')
    await drag(page, '.lt-header-cell[data-column-id="c1"]', '.lt-header-cell[data-column-id="c3"]')
    assert.equal(await pageText(page), '')
    await page.close()
  })

  test('a drag across cells selects no page text', async () => {
    const page = await open('sheet')
    await drag(page, sheetCell('r3', 'c1'), sheetCell('r1', 'c3'))
    assert.equal(await pageText(page), '')
    await page.close()
  })

  test('a drag in the formula bar selects its text', async () => {
    const page = await open('sheet')
    const box = await rect(page, '.lt-sheet-formula')
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + 4, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 4, y, { steps: 10 })
    await page.mouse.up()
    const selected = await page.evaluate(() => {
      const input = document.querySelector('.lt-sheet-formula')
      return input.value.slice(input.selectionStart, input.selectionEnd)
    })
    assert.equal(selected, '=SUM(A1,B2,C3,D4', 'the colored copy is not in the way')
    await page.close()
  })
})

describe('a grid with no cell ranges', () => {
  test('a drag across cells selects the text, as before', async () => {
    const page = await open('grid')
    await drag(page, cell(10, 2), cell(12, 4))
    assert.notEqual(await pageText(page), '')
    await page.close()
  })

  test('a header drag selects no page text: a header is a control (sort, reorder)', async () => {
    const page = await open('grid')
    await drag(page, '.lt-header-cell[data-column-id="c0"]', '.lt-header-cell[data-column-id="c3"]')
    assert.equal(await pageText(page), '')
    await page.close()
  })
})
