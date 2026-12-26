// The places of the overlays of LatticeGrid: the editors and the notes. Each function measures
// where the overlay lands and moves it by the difference, so it works in any containing block and
// with a scaled page.
import { px } from './views.ts'

/** The part of the page that shows cells, in client px. */
export interface CellView {
  top: number
  bottom: number
  left: number
  right: number
}

/** Client px for each CSS px of an element: a transform on the page changes it. */
const scaleOf = (el: HTMLElement, box: DOMRect) =>
  (el.offsetWidth > 0 ? box.width / el.offsetWidth : 1) || 1

/** Moves an overlay at `top: 0; left: 0` to a point in client px. */
function moveTo(overlay: HTMLElement, at: DOMRect, x: number, y: number) {
  const scale = scaleOf(overlay, at)
  overlay.style.top = px((y - at.top) / scale)
  overlay.style.left = px((x - at.left) / scale)
}

/** Puts an overlay under an element. */
export function putUnder(overlay: HTMLElement, anchor: HTMLElement) {
  Object.assign(overlay.style, { position: 'absolute', top: '0px', left: '0px', zIndex: '10' })
  const at = overlay.getBoundingClientRect()
  const to = anchor.getBoundingClientRect()
  moveTo(overlay, at, to.left, to.bottom)
}

/**
 * The top of a popup editor. It opens under the cell, so the cell stays in view. When it does not
 * fit under the cell, it opens over the cell; when it fits neither, it moves up into the view.
 */
function popupTop(cell: DOMRect, height: number, view: CellView) {
  if (cell.bottom + height <= view.bottom) return cell.bottom
  if (cell.top - height >= view.top) return cell.top - height
  return Math.max(view.top, view.bottom - height)
}

const isOutside = (cell: DOMRect, view: CellView) =>
  cell.bottom <= view.top ||
  cell.top >= view.bottom ||
  cell.right <= view.left ||
  cell.left >= view.right

/** Puts the editor on its cell. When the cell is out of the view, the editor is clipped. */
export function putEditor(editor: HTMLElement, cell: HTMLElement, view: CellView) {
  // A popup editor can be larger than the cell (a calendar): the cell size is its minimum.
  const popup = editor.dataset['ltEditMode'] === 'popup'
  Object.assign(editor.style, {
    position: 'absolute',
    top: '0px',
    left: '0px',
    width: popup ? 'max-content' : px(cell.offsetWidth),
    minWidth: popup ? px(cell.offsetWidth) : '',
    minHeight: px(cell.offsetHeight),
  })
  editor.style.setProperty('--lt-editor-block-size', px(cell.offsetHeight))
  const box = cell.getBoundingClientRect()
  const at = editor.getBoundingClientRect()
  moveTo(editor, at, box.left, popup ? popupTop(box, at.height, view) : box.top)
  const out = isOutside(box, view)
  editor.toggleAttribute('data-lt-offscreen', out)
  editor.style.clipPath = out ? 'inset(50%)' : ''
}

/** Puts the row editor over its row, and each field over its cell. */
export function putRowEditor(overlay: HTMLElement, row: HTMLElement, scroller: HTMLElement) {
  const view = scroller.getBoundingClientRect()
  Object.assign(overlay.style, {
    position: 'absolute',
    top: '0px',
    left: '0px',
    width: px(scroller.clientWidth),
    minHeight: px(row.offsetHeight),
  })
  const at = overlay.getBoundingClientRect()
  const scale = scaleOf(overlay, at)
  moveTo(overlay, at, view.left, row.getBoundingClientRect().top)
  for (const field of overlay.querySelectorAll<HTMLElement>('[data-column-id]')) {
    const id = field.dataset['columnId'] ?? ''
    const cell = row.querySelector<HTMLElement>(`:scope > [data-column-id="${CSS.escape(id)}"]`)
    if (!cell) continue
    Object.assign(field.style, {
      position: 'absolute',
      top: '0px',
      left: px((cell.getBoundingClientRect().left - view.left) / scale),
      width: px(cell.offsetWidth),
      height: px(cell.offsetHeight),
    })
  }
}
