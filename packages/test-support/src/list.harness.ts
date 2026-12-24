import { ComponentHarness, Harness, createQuery, role, timeoutFor } from '@harnessed-ts/core'
import type { EnvConfig, Query, Selector, WaitOptions } from '@harnessed-ts/core'
import { LazyQuery } from './lazy-query.ts'

const PREFIX = '@ember-lattice/test-support:'

/** The item role of each list role (docs/prd/2026-12-01-m3-list-board-contract/index.html, section 1). */
const ITEM_ROLE: Record<string, string> = { list: 'listitem', feed: 'article', listbox: 'option' }

const frame = () => new Promise(resolve => requestAnimationFrame(resolve))

/**
 * The Lattice list (`role=list`, `feed` or `listbox`). Use `ListHarness.named(env, label, role)`
 * to find a list by its accessible name. It reads only the DOM and the ARIA in the M3 contract.
 * The item reads see the rendered items only: a virtual list renders the items near the view.
 */
@Harness({ host: role('list') })
export class ListHarness extends ComponentHarness {
  #role = 'list'

  /** The list with this accessible name (`aria-label`) and role. */
  static named<T extends ListHarness>(
    this: new (env: EnvConfig, parentScope?: readonly Selector[]) => T,
    env: EnvConfig,
    label: string,
    listRole: 'list' | 'feed' | 'listbox' = 'list',
    parentScope: readonly Selector[] = [],
  ): T {
    const list = new this(env, parentScope)
    list._scope = [...parentScope, role(listRole, { name: label })]
    ;(list as ListHarness).#role = listRole
    return list
  }

  #items(): Query {
    return createQuery(this._env, this._scope, role(ITEM_ROLE[this.#role] ?? 'listitem'))
  }

  /** The number of items in the list: `aria-setsize` of a rendered item, or 0. */
  async itemCount(): Promise<number> {
    const items = this.#items()
    if ((await items.count()) === 0) return 0
    return Number(await items.nth(0).attribute('aria-setsize'))
  }

  /** The `data-item-id` of each rendered item, in the order of `aria-posinset`. */
  async renderedItemIds(): Promise<string[]> {
    const items = await this.#items().map(async item => ({
      id: (await item.attribute('data-item-id')) ?? '',
      at: Number(await item.attribute('aria-posinset')),
    }))
    return items.sort((a, b) => a.at - b.at).map(item => item.id)
  }

  /** The rendered item with this ID. It is absent when the item is not rendered. */
  item(id: string): Query {
    return new LazyQuery(this._scope, role(ITEM_ROLE[this.#role] ?? 'listitem'), async () => {
      const found = await this.#items().filter(
        async item => (await item.attribute('data-item-id')) === id,
      )
      return found[0]
    })
  }

  /** The IDs of the rendered items with `aria-selected=true`, in order. */
  async selectedIds(): Promise<string[]> {
    const ids: string[] = []
    for (const item of await this.#items().all()) {
      if ((await item.attribute('aria-selected')) === 'true') {
        ids.push((await item.attribute('data-item-id')) ?? '')
      }
    }
    const order = await this.renderedItemIds()
    return ids.sort((a, b) => order.indexOf(a) - order.indexOf(b))
  }

  /**
   * The `data-item-id` of the first item in the view: the first rendered item, in the order of
   * `aria-posinset`, whose box ends below the top of the scroll view. Null in an empty list.
   * This read needs an in-page driver, as `scrollToItem` does.
   */
  async firstVisibleItemId(): Promise<string | null> {
    const scroller = this.#scroller()
    const box = scroller.getBoundingClientRect()
    // Client px to CSS px: a transform on the page (the test container scale) changes the ratio.
    const ratio = scroller.clientHeight > 0 ? box.height / scroller.clientHeight : 1
    const items = [...scroller.querySelectorAll<HTMLElement>('[data-item-id]')].sort(
      (a, b) => Number(a.getAttribute('aria-posinset')) - Number(b.getAttribute('aria-posinset')),
    )
    const first = items.find(
      item => (item.getBoundingClientRect().bottom - box.top) / (ratio || 1) > 1,
    )
    return first?.dataset['itemId'] ?? null
  }

  /** The IDs of the items with `tabindex=0`. A listbox has one tab stop. In-page only. */
  async tabStops(): Promise<string[]> {
    return [...this.#element().querySelectorAll<HTMLElement>('[tabindex="0"]')].map(
      el => el.closest<HTMLElement>('[data-item-id]')?.dataset['itemId'] ?? '',
    )
  }

  /** The ID of the item that has the focus, or that holds the element with the focus, or null. */
  async focusedItemId(): Promise<string | null> {
    const active = document.activeElement
    if (active === null || !this.#element().contains(active)) return null
    return active.closest<HTMLElement>('[data-item-id]')?.dataset['itemId'] ?? null
  }

  /** The IDs of the items that the list holds out of range (`data-held`), in order. In-page only. */
  async heldItemIds(): Promise<string[]> {
    return [...this.#element().querySelectorAll<HTMLElement>('[data-item-id][data-held]')].map(
      el => el.dataset['itemId'] ?? '',
    )
  }

  /** True when the list has `aria-multiselectable=true`. */
  async isMultiselectable(): Promise<boolean> {
    return (await this.self.attribute('aria-multiselectable')) === 'true'
  }

  /**
   * Sends a `keydown` of the key, with the modifiers, to a rendered item, then waits for the
   * render. A typed character goes as a plain key, so typeahead works. In-page only.
   */
  async press(id: string, key: string, modifiers: KeyboardEventInit = {}): Promise<void> {
    const item = this.#element().querySelector(`[data-item-id="${CSS.escape(id)}"]`)
    if (item === null) throw new Error(`${PREFIX} the item "${id}" is not rendered.`)
    item.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }),
    )
    await frame()
    await this.self.waitFor('visible')
  }

  /** Sets the `scrollTop` of the list, in CSS px, and waits for the render. In-page only. */
  async scrollTo(top: number, options?: WaitOptions): Promise<void> {
    await this.#scrollTo(this.#scroller(), top, options)
  }

  /** True while a load call is in progress (`aria-busy=true`). */
  async isBusy(): Promise<boolean> {
    return (await this.self.attribute('aria-busy')) === 'true'
  }

  /**
   * Scrolls until the item renders, then puts it at the top of the view. The harness does not
   * know where an item is that is not rendered, so it scans from the top, one view at a time.
   */
  async scrollToItem(id: string, options?: WaitOptions): Promise<void> {
    const scroller = this.#scroller()
    const deadline = Date.now() + timeoutFor(options?.timeout)
    const selector = `[data-item-id="${CSS.escape(id)}"]`
    if (scroller.querySelector(selector) === null) await this.#scrollTo(scroller, 0, options)
    while (scroller.querySelector(selector) === null) {
      const max = scroller.scrollHeight - scroller.clientHeight
      if (Date.now() > deadline || scroller.scrollTop >= max) {
        throw new Error(`${PREFIX} the item "${id}" did not render.`)
      }
      await this.#scrollTo(
        scroller,
        Math.min(scroller.scrollTop + scroller.clientHeight, max),
        options,
      )
    }
    const item = scroller.querySelector<HTMLElement>(selector)
    if (item === null) return
    // Client px to CSS px: a transform on the page (the test container scale) changes the ratio.
    const box = scroller.getBoundingClientRect()
    const ratio = scroller.clientHeight > 0 ? box.height / scroller.clientHeight : 1
    const delta = (item.getBoundingClientRect().top - box.top) / (ratio || 1)
    await this.#scrollTo(scroller, scroller.scrollTop + delta, options)
  }

  /** Scrolls to the end, again while the measured items make the list longer. */
  async scrollToEnd(options?: WaitOptions): Promise<void> {
    const scroller = this.#scroller()
    const deadline = Date.now() + timeoutFor(options?.timeout)
    let height = -1
    while (height !== scroller.scrollHeight && Date.now() <= deadline) {
      height = scroller.scrollHeight
      await this.#scrollTo(scroller, height, options)
    }
  }

  async #scrollTo(scroller: HTMLElement, top: number, options?: WaitOptions) {
    scroller.scrollTop = top
    // The scroll event comes before the next frame; the list then renders, and the driver settles.
    await frame()
    await frame()
    await this.self.waitFor('visible', options)
  }

  /**
   * The text of the loading row (`role=status`, outside the list element), or null when the list
   * does not load. In-page drivers only.
   */
  async loadingText(): Promise<string | null> {
    return this.#loading()?.textContent?.trim() ?? null
  }

  /** The edge where the list loads (`data-edge` of the loading row), or null. In-page only. */
  async loadingEdge(): Promise<'start' | 'end' | null> {
    return (this.#loading()?.getAttribute('data-edge') ?? null) as 'start' | 'end' | null
  }

  #loading(): Element | null {
    return this.#element().parentElement?.querySelector(':scope > [role="status"]') ?? null
  }

  /**
   * The scroll element of the list, for the actions that the harnessed `Query` API does not
   * have. This works only with an in-page driver (`@harnessed-ts/ember`, `@harnessed-ts/dom`).
   */
  #scroller(): HTMLElement {
    const scroller = this.#element().querySelector<HTMLElement>('.lt-list-scroller')
    if (scroller === null) throw new Error(`${PREFIX} the list has no scroller.`)
    return scroller
  }

  /** The list element (the role element). In-page drivers only. */
  #element(): HTMLElement {
    if (globalThis.document === undefined) {
      throw new Error(`${PREFIX} this action needs an in-page driver (ember or dom).`)
    }
    const host = this._scope.findLast(selector => selector.type === 'role')
    const name = host?.type === 'role' ? host.options?.name : undefined
    // shortcut: finds the list in the whole document, not in the parent scope; scope it if pages show two lists with one name.
    const lists = [...document.querySelectorAll<HTMLElement>(`[role="${this.#role}"]`)].filter(
      list => {
        const label = list.getAttribute('aria-label') ?? ''
        if (name === undefined) return true
        return name instanceof RegExp ? name.test(label) : label === name
      },
    )
    if (lists.length !== 1) {
      throw new Error(`${PREFIX} expected 1 list named "${String(name)}", found ${lists.length}.`)
    }
    return lists[0]!
  }
}
