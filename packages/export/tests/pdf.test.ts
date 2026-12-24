import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { PDFArray, PDFDocument, PDFRawStream } from 'pdf-lib'
import { toPdf } from '../src/pdf.ts'
import type { ExportSheet } from '../src/sheet.ts'

const LONG = 'A very long note that does not fit in a narrow column at all'

function sheetOf(rowCount: number): ExportSheet {
  return {
    columns: [
      { id: 'name', header: 'Name', width: 200 },
      { id: 'note', header: 'Note', width: 120 },
      { id: 'n', header: 'Amount', width: 800 },
    ],
    headerGroups: [[{ label: 'Orders', start: 0, span: 3 }]],
    rows: Array.from({ length: rowCount }, (_, i) => ({
      id: `r${i}`,
      level: 0,
      group: false,
      cells: [
        { value: `Row ${i}`, text: `Row ${i}` },
        { value: i === 0 ? LONG : '東京', text: i === 0 ? LONG : '東京' },
        { value: i, text: String(i) },
      ],
    })),
    totals: [
      { value: 'Total', text: 'Total' },
      { value: null, text: '' },
      { value: 1, text: '1' },
    ],
  }
}

/** The text of each page: pdf-lib deflates the content and writes text as hex strings. */
async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes)
  return doc.getPages().map(page => {
    const contents = page.node.Contents()
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents]
    const raw = streams
      .map(ref => doc.context.lookup(ref))
      .filter(stream => stream instanceof PDFRawStream)
      .map(stream => Buffer.from(inflateSync(stream.contents)).toString('latin1'))
      .join('\n')
    return [...raw.matchAll(/<([0-9A-Fa-f]+)> Tj/g)]
      .map(([, hex]) => Buffer.from(hex!, 'hex').toString('latin1'))
      .join('|')
  })
}

describe('toPdf', () => {
  it('writes pages with the header on each page, and the title', async () => {
    const bytes = await toPdf(sheetOf(120), { title: 'Orders report', pageSize: 'Letter' })
    const doc = await PDFDocument.load(bytes)
    expect(doc.getTitle()).toBe('Orders report')
    expect(doc.getPageCount()).toBeGreaterThan(2)
    const texts = await pageTexts(bytes)
    expect(texts.every(text => text.includes('Name|Note|Amount'))).toBe(true)
    expect(texts.every(text => text.includes('Orders|'))).toBe(true)
    expect(texts[0]).toContain('Orders report')
    expect(texts.at(-1)).toContain('Total')
    expect(texts.join('|')).toContain('Row 119')
  })

  it('takes the page size and the orientation', async () => {
    const landscape = await PDFDocument.load(
      await toPdf(sheetOf(1), { pageSize: 'A4', orientation: 'landscape' }),
    )
    const { width, height } = landscape.getPage(0).getSize()
    expect([Math.round(width), Math.round(height)]).toEqual([842, 595])
    const fewer = (
      await PDFDocument.load(await toPdf(sheetOf(120), { orientation: 'landscape' }))
    ).getPageCount()
    const more = (await PDFDocument.load(await toPdf(sheetOf(120)))).getPageCount()
    expect(fewer).toBeGreaterThan(more)
  })

  it('cuts a title that is wider than the table at the size of the title', async () => {
    const title = 'W'.repeat(60)
    const [first] = await pageTexts(await toPdf(sheetOf(1), { title }))
    const shown = first!.split('|')[0]!
    const font = await (await PDFDocument.create()).embedFont('Helvetica-Bold')
    const text = shown.replace('\x85', '…')
    expect(text).toMatch(/^W+…$/)
    expect(font.widthOfTextAtSize(text, 9 * 1.4)).toBeLessThanOrEqual(595.28 - 72)
  })

  it('cuts a text of 50,000 characters without a measure of each length', async () => {
    const long = 'lorem ipsum '.repeat(4200)
    const sheet = sheetOf(1)
    sheet.rows[0]!.cells[1] = { value: long, text: long }
    const [first] = await pageTexts(await toPdf(sheet))
    const cut = first!.split('|').find(text => text.startsWith('lorem'))
    expect(cut).toMatch(/^lorem[a-z ]*\x85$/)
    sheet.rows[0]!.cells[1] = { value: long, text: long.slice(0, 80) }
    expect((await pageTexts(await toPdf(sheet)))[0]).toContain(`|${cut}|`)
  })

  it('cuts long text with an ellipsis, and replaces characters the font does not have', async () => {
    const [first] = await pageTexts(await toPdf(sheetOf(2)))
    expect(first).not.toContain(LONG)
    // 0x85 is the ellipsis in WinAnsi.
    expect(first).toMatch(/\|A very [^|]*\x85\|/)
    expect(first).toContain('|??|')
  })
})
