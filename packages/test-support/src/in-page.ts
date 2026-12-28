// The in-page actions that the harnessed `Query` API does not have: a pointer drag, a clipboard
// event, a key with modifiers, a double click. They need an in-page driver (`@harnessed-ts/ember`
// or `@harnessed-ts/dom`). The Sheet and the editing harnesses use them.
import type { BoundingBox } from '@harnessed-ts/core'
import type { Modifiers } from './grid.harness.ts'

export const PREFIX = '@ember-lattice/test-support:'

/** The document, or an error when the driver does not run in the page. */
export function pageDocument(): Document {
  if (globalThis.document === undefined) {
    throw new Error(`${PREFIX} this action needs an in-page driver (ember or dom).`)
  }
  return globalThis.document
}

/** The one element with this role and `aria-label`. */
export function byLabel(kind: string, label: string): HTMLElement {
  // shortcut: finds the element in the whole document, not in a parent scope.
  const found = [...pageDocument().querySelectorAll<HTMLElement>(`[role="${kind}"]`)].filter(
    el => el.getAttribute('aria-label') === label,
  )
  if (found.length !== 1) {
    throw new Error(`${PREFIX} expected 1 ${kind} named "${label}", found ${found.length}.`)
  }
  return found[0]!
}

/** The name of a column header: its `aria-label` (the label only), else its text. */
export function headerNameOf(header: Element): string {
  return header.getAttribute('aria-label') ?? header.textContent?.trim() ?? ''
}

/** The text of an element without its `aria-hidden` parts: the text that a reader gets. */
export function readText(el: Element): string {
  let text = ''
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? ''
    else if (node instanceof Element && node.getAttribute('aria-hidden') !== 'true') {
      text += readText(node)
    }
  }
  return text.replace(/\s+/g, ' ').trim()
}

/** Sends `keydown` and `keyup` to an element, as the browser does for a key with modifiers. */
export function sendKey(target: Element, key: string, modifiers: Modifiers = {}): void {
  for (const type of ['keydown', 'keyup']) {
    target.dispatchEvent(
      new KeyboardEvent(type, {
        key,
        bubbles: true,
        cancelable: true,
        composed: true,
        ...modifiers,
      }),
    )
  }
}

/** Two clicks, then a `dblclick` event, as a browser sends them. */
export function sendDoubleClick(target: Element): void {
  const init = { bubbles: true, cancelable: true, composed: true }
  target.dispatchEvent(new MouseEvent('click', { ...init, detail: 1 }))
  target.dispatchEvent(new MouseEvent('click', { ...init, detail: 2 }))
  target.dispatchEvent(new MouseEvent('dblclick', { ...init, detail: 2 }))
}

/** Sends one mouse event. False: the page canceled its default action, for example the focus. */
export function sendMouse(target: Element, type: string, buttons: number): boolean {
  const Kind = type.startsWith('pointer') ? PointerEvent : MouseEvent
  return target.dispatchEvent(
    new Kind(type, { bubbles: true, cancelable: true, composed: true, button: 0, buttons }),
  )
}

/** The clipboard data after a copy or a cut, and whether the grid handled the event. */
export interface ClipboardResult {
  text: string
  html: string
  handled: boolean
}

/**
 * Sends a clipboard event to the element with the focus, as the browser does on Ctrl+C, Ctrl+X
 * or Ctrl+V. For a paste, `text` is the `text/plain` data.
 */
export function sendClipboard(type: 'copy' | 'cut' | 'paste', text?: string): ClipboardResult {
  const data = new DataTransfer()
  if (text !== undefined) data.setData('text/plain', text)
  const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true })
  const target = pageDocument().activeElement
  if (target === null) throw new Error(`${PREFIX} no element has the focus.`)
  target.dispatchEvent(event)
  return {
    text: data.getData('text/plain'),
    html: data.getData('text/html'),
    handled: event.defaultPrevented,
  }
}

/** Drags the fill handle of a grid to the center of a box (a cell), and drops it there. */
export function dragFillHandle(grid: HTMLElement, to: BoundingBox): void {
  const handle = grid.querySelector<HTMLElement>('.lt-fill-handle')
  if (handle === null) throw new Error(`${PREFIX} the grid shows no fill handle.`)
  const from = handle.getBoundingClientRect()
  const init = { bubbles: true, cancelable: true, pointerId: 1, button: 0, isPrimary: true }
  const at = { clientX: to.x + to.width / 2, clientY: to.y + to.height / 2 }
  handle.dispatchEvent(
    new PointerEvent('pointerdown', { ...init, clientX: from.left, clientY: from.top }),
  )
  handle.dispatchEvent(new PointerEvent('pointermove', { ...init, ...at }))
  handle.dispatchEvent(new PointerEvent('pointerup', { ...init, ...at }))
}

/**
 * The accessible name (`aria-label`, else the text) of the element with the focus in the page,
 * or `null` when the body has it. Use it for a control outside a harness. In-page only.
 */
export function focusedName(): string | null {
  const active = pageDocument().activeElement
  if (active === null || active === pageDocument().body) return null
  return active.getAttribute('aria-label') ?? (active.textContent ?? '').trim()
}
