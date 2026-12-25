// PDF through pdf-lib (spike S9). pdf-lib loads on demand, at the first call.
import is from '@sindresorhus/is'
import type { PDFDocument, PDFFont, PDFPage } from 'pdf-lib'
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

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)

/** The place and the size of each part of the table, in points. */
interface Layout {
  fontSize: number
  rowHeight: number
  /** The width and the height of the page. */
  size: [number, number]
  tableWidth: number
  /** The width of the line under the header: the table can be narrower than the page. */
  lineWidth: number
  widths: number[]
  lefts: number[]
}

function layoutOf(sheet: ExportSheet, size: [number, number], fontSize: number): Layout {
  const tableWidth = size[0] - 2 * MARGIN
  const natural = sheet.columns.reduce((total, column) => total + column.width * PX, 0)
  const scale = natural > tableWidth ? tableWidth / natural : 1
  const widths = sheet.columns.map(column => column.width * PX * scale)
  const lefts: number[] = []
  let left = 0
  for (const width of widths) {
    lefts.push(MARGIN + left)
    left += width
  }
  return {
    fontSize,
    rowHeight: fontSize * 1.6,
    size,
    tableWidth,
    lineWidth: tableWidth * Math.min(1, natural / tableWidth),
    widths,
    lefts,
  }
}

interface Fonts {
  regular: PDFFont
  bold: PDFFont
}

/** Changes a text to what a font can write, and cuts it to a width. */
class TextFitter {
  private readonly charset: Set<number>

  // shortcut: the standard fonts have WinAnsi glyphs only; other characters become `?`. Embed a
  // Unicode font with fontkit for CJK and other scripts.
  constructor(font: PDFFont) {
    this.charset = new Set(font.getCharacterSet())
  }

  private clean(text: string): string {
    return [...text.replace(/[\r\n\t]+/g, ' ')]
      .map(ch => (this.charset.has(ch.codePointAt(0)!) ? ch : '?'))
      .join('')
  }

  fit(text: string, font: PDFFont, width: number, at: number): string {
    let out = this.clean(text)
    const most = Math.ceil(Math.max(width, 0) / (at * MIN_ADVANCE)) + 1
    if (out.length > most) out = out.slice(0, most)
    else if (font.widthOfTextAtSize(out, at) <= width) return out
    while (out.length > 0 && font.widthOfTextAtSize(out + ELLIPSIS, at) > width) {
      out = out.slice(0, -1)
    }
    return out + ELLIPSIS
  }
}

/** Draws the table from the top of the first page down, and adds the pages. */
class PdfTable {
  private readonly text: TextFitter
  private page: PDFPage
  private y: number

  constructor(
    private readonly doc: PDFDocument,
    private readonly sheet: ExportSheet,
    private readonly layout: Layout,
    private readonly fonts: Fonts,
  ) {
    this.text = new TextFitter(fonts.regular)
    this.page = doc.addPage(layout.size)
    this.y = layout.size[1] - MARGIN
  }

  title(title: string) {
    const { tableWidth, fontSize } = this.layout
    const size = fontSize * 1.4
    this.page.drawText(this.text.fit(title, this.fonts.bold, tableWidth, size), {
      x: MARGIN,
      y: this.y - size,
      size,
      font: this.fonts.bold,
    })
    this.y -= fontSize * 2.4
  }

  header() {
    const { lefts, widths, rowHeight } = this.layout
    const font = this.fonts.bold
    for (const groups of this.sheet.headerGroups) {
      for (const { label, start, span } of groups) {
        this.draw({
          text: label,
          x: lefts[start]!,
          width: sum(widths.slice(start, start + span)),
          font,
        })
      }
      this.y -= rowHeight
    }
    this.sheet.columns.forEach((column, c) =>
      this.draw({ text: column.header, x: lefts[c]!, width: widths[c]!, font }),
    )
    this.y -= rowHeight
    this.line()
  }

  private row(cells: ExportCell[], font: PDFFont, level = 0) {
    const { lefts, widths, rowHeight, size } = this.layout
    if (this.y - rowHeight < MARGIN) {
      this.page = this.doc.addPage(size)
      this.y = size[1] - MARGIN
      this.header()
    }
    cells.forEach((cell, c) => {
      const indent = c === 0 ? level * INDENT : 0
      const end = is.number(cell.value)
      this.draw({ text: cell.text, x: lefts[c]! + indent, width: widths[c]! - indent, font, end })
    })
    this.y -= rowHeight
  }

  /** The rows, then the totals row under a line. */
  body() {
    const { regular, bold } = this.fonts
    for (const { cells, group, level } of this.sheet.rows) {
      this.row(cells, group ? bold : regular, level)
    }
    if (this.sheet.totals) {
      this.line()
      this.row(this.sheet.totals, bold)
    }
  }

  private line() {
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: MARGIN + this.layout.lineWidth, y: this.y },
      thickness: 0.5,
    })
  }

  private draw(cell: { text: string; x: number; width: number; font: PDFFont; end?: boolean }) {
    const { text, x, width, font, end = false } = cell
    const { fontSize } = this.layout
    const shown = this.text.fit(text, font, width - 2 * PADDING, fontSize)
    if (shown === '' || shown === ELLIPSIS) return
    const textX = end ? x + width - PADDING - font.widthOfTextAtSize(shown, fontSize) : x + PADDING
    this.page.drawText(shown, { x: textX, y: this.y - fontSize - 2, size: fontSize, font })
  }
}

/** The page size in points, with the short side first in portrait. */
function pageSizeOf(size: readonly number[], orientation: PdfOptions['orientation']) {
  const [short, long] = [...size].sort((a, b) => a - b) as [number, number]
  return (orientation === 'landscape' ? [long, short] : [short, long]) as [number, number]
}

/**
 * Writes the sheet as a paged table. The header rows repeat on each page. The columns keep
 * their grid widths, or shrink in proportion when the table is wider than the page. Text that
 * does not fit is cut with an ellipsis.
 */
export async function toPdf(sheet: ExportSheet, options: PdfOptions = {}): Promise<Uint8Array> {
  const { PDFDocument, PageSizes, StandardFonts } = await import('pdf-lib')
  const { pageSize = 'A4', orientation, title, fontSize = 9 } = options
  const doc = await PDFDocument.create()
  if (title) doc.setTitle(title)
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const size = pageSizeOf(is.array(pageSize) ? pageSize : PageSizes[pageSize], orientation)

  const table = new PdfTable(doc, sheet, layoutOf(sheet, size, fontSize), { regular, bold })
  if (title) table.title(title)
  table.header()
  table.body()
  return doc.save()
}
