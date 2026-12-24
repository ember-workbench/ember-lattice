// PDF through pdf-lib (spike S9). pdf-lib loads on demand, at the first call.
import is from '@sindresorhus/is'
import type { PDFFont, PDFPage } from 'pdf-lib'
import type { ExportCell, ExportSheet } from './sheet'

export interface PdfOptions {
  /** `A4` (default), `Letter`, or `[width, height]` in points. */
  pageSize?: 'A4' | 'Letter' | [number, number]
  /** Default `portrait`. */
  orientation?: 'portrait' | 'landscape'
  /** The document title, also drawn at the top of the first page. */
  title?: string
  /** Default 9 points. */
  fontSize?: number
}

const MARGIN = 36
const PADDING = 3
const INDENT = 8
/** CSS pixels to points. */
const PX = 0.75
/**
 * No glyph of the two fonts moves the pen less than this, in ems (0.152 with the kerning). So a
 * longer text cannot fit, and `fit` does not measure it.
 */
const MIN_ADVANCE = 0.15
const ELLIPSIS = '…'

/**
 * Writes the sheet as a paged table. The header rows repeat on each page. The columns keep
 * their grid widths, or shrink in proportion when the table is wider than the page. Text that
 * does not fit is cut with an ellipsis.
 */
export async function toPdf(sheet: ExportSheet, options: PdfOptions = {}): Promise<Uint8Array> {
  const { PDFDocument, PageSizes, StandardFonts } = await import('pdf-lib')
  const { pageSize = 'A4', orientation = 'portrait', title, fontSize = 9 } = options
  const doc = await PDFDocument.create()
  if (title) doc.setTitle(title)
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)

  const [short, long] = [...(is.array(pageSize) ? pageSize : PageSizes[pageSize])].sort(
    (a, b) => a - b,
  ) as [number, number]
  const size: [number, number] = orientation === 'landscape' ? [long, short] : [short, long]
  const tableWidth = size[0] - 2 * MARGIN
  const natural = sheet.columns.reduce((sum, column) => sum + column.width * PX, 0)
  const scale = natural > tableWidth ? tableWidth / natural : 1
  const widths = sheet.columns.map(column => column.width * PX * scale)
  const lefts = widths.map((_, c) => MARGIN + widths.slice(0, c).reduce((a, b) => a + b, 0))
  const rowHeight = fontSize * 1.6

  // shortcut: the standard fonts have WinAnsi glyphs only; other characters become `?`. Embed a
  // Unicode font with fontkit for CJK and other scripts.
  const charset = new Set(regular.getCharacterSet())
  const clean = (text: string) =>
    [...text.replace(/[\r\n\t]+/g, ' ')]
      .map(ch => (charset.has(ch.codePointAt(0)!) ? ch : '?'))
      .join('')
  const fit = (text: string, font: PDFFont, width: number, at = fontSize) => {
    let out = clean(text)
    const most = Math.ceil(Math.max(width, 0) / (at * MIN_ADVANCE)) + 1
    if (out.length > most) out = out.slice(0, most)
    else if (font.widthOfTextAtSize(out, at) <= width) return out
    while (out.length > 0 && font.widthOfTextAtSize(out + ELLIPSIS, at) > width) {
      out = out.slice(0, -1)
    }
    return out + ELLIPSIS
  }

  let page: PDFPage
  let y = 0
  const draw = (text: string, x: number, width: number, font: PDFFont, end = false) => {
    const shown = fit(text, font, width - 2 * PADDING)
    if (shown === '' || shown === ELLIPSIS) return
    const textX = end ? x + width - PADDING - font.widthOfTextAtSize(shown, fontSize) : x + PADDING
    page.drawText(shown, { x: textX, y: y - fontSize - 2, size: fontSize, font })
  }
  const line = () =>
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: MARGIN + tableWidth * Math.min(1, natural / tableWidth), y },
      thickness: 0.5,
    })
  const header = () => {
    for (const groups of sheet.headerGroups) {
      for (const group of groups) {
        const width = widths.slice(group.start, group.start + group.span).reduce((a, b) => a + b, 0)
        draw(group.label, lefts[group.start]!, width, bold)
      }
      y -= rowHeight
    }
    sheet.columns.forEach((column, c) => draw(column.header, lefts[c]!, widths[c]!, bold))
    y -= rowHeight
    line()
  }
  const newPage = (first: boolean) => {
    page = doc.addPage(size)
    y = size[1] - MARGIN
    if (first && title) {
      page.drawText(fit(title, bold, tableWidth, fontSize * 1.4), {
        x: MARGIN,
        y: y - fontSize * 1.4,
        size: fontSize * 1.4,
        font: bold,
      })
      y -= fontSize * 2.4
    }
    header()
  }
  const row = (cells: ExportCell[], font: PDFFont, level = 0) => {
    if (y - rowHeight < MARGIN) newPage(false)
    cells.forEach((cell, c) => {
      const indent = c === 0 ? level * INDENT : 0
      const end = is.number(cell.value)
      draw(cell.text, lefts[c]! + indent, widths[c]! - indent, font, end)
    })
    y -= rowHeight
  }

  newPage(true)
  for (const data of sheet.rows) row(data.cells, data.group ? bold : regular, data.level)
  if (sheet.totals) {
    line()
    row(sheet.totals, bold)
  }
  return doc.save()
}
