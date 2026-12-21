import { ComponentHarness, Harness, role } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { ListHarness } from './list.harness.ts'

const PREFIX = '@ember-lattice/test-support:'

const frame = () => new Promise(resolve => requestAnimationFrame(resolve))

interface Point {
  clientX: number
  clientY: number
}

/**
 * The Lattice board (`role=region`). Use `BoardHarness.named(env, label)` to find a board by
 * its accessible name. It reads only the DOM and the ARIA in the M3 contract, section 2. The
 * card reads see the rendered cards only: each lane is a virtual list. The moves send DOM events,
 * so they need an in-page driver (`@harnessed-ts/ember`, `@harnessed-ts/dom`).
 *
 * On a board with `@swimlanes`, each lane read and action takes an optional swimlane key. With
 * no swimlane key, it uses the lane in the first swimlane.
 */
@Harness({ host: role('region') })
export class BoardHarness extends ComponentHarness {
  /** The board with this accessible name (`aria-label`). */
  static named<T extends BoardHarness>(
    this: new (env: EnvConfig, parentScope?: readonly Selector[]) => T,
    env: EnvConfig,
    label: string,
    parentScope: readonly Selector[] = [],
  ): T {
    const board = new this(env, parentScope)
    board._scope = [...parentScope, role('region', { name: label })]
    return board
  }

  /** The lane keys (`data-lane`), in order. With swimlanes, each key one time. */
  async lanes(): Promise<string[]> {
    return [...new Set(this.#lanes().map(lane => lane.dataset['lane'] ?? ''))]
  }

  /** The swimlane keys (`data-swimlane`), in order. Empty on a board with no swimlanes. */
  async swimlanes(): Promise<string[]> {
    return this.#swimlanes().map(row => row.dataset['swimlane'] ?? '')
  }

  /** The `ListHarness` of the listbox in a lane (in a swimlane). */
  async lane(key: string, swimlane?: string): Promise<ListHarness> {
    const list = this.#lane(key, swimlane).querySelector('.lt-list')
    return ListHarness.named(
      this._env,
      list?.getAttribute('aria-label') ?? '',
      'listbox',
      this._scope,
    )
  }

  /** The IDs of the rendered cards in a lane (in a swimlane), in order. */
  async cardsIn(key: string, swimlane?: string): Promise<string[]> {
    return this.#options(this.#lane(key, swimlane)).map(card => card.dataset['itemId'] ?? '')
  }

  /** The text of the lane heading (`role=heading`): the lane label and its card count. */
  async laneTitle(key: string, swimlane?: string): Promise<string> {
    return text(this.#lane(key, swimlane).querySelector('[role="heading"]'))
  }

  /** The text of the swimlane heading: the swimlane label and its card count. */
  async swimlaneTitle(key: string): Promise<string> {
    const row = this.#swimlanes().find(el => el.dataset['swimlane'] === key)
    if (row === undefined) throw new Error(`${PREFIX} the board has no swimlane "${key}".`)
    return text(row.querySelector(':scope > [role="heading"]'))
  }

  /** The text of the live region (`.lt-board-live`). */
  async announcement(): Promise<string> {
    return this.#board().querySelector('.lt-board-live')?.textContent?.trim() ?? ''
  }

  /** The `aria-live` value of the live region, and whether it is visually hidden (1px or less). */
  async liveRegion(): Promise<{ live: string | null; hidden: boolean }> {
    const live = this.#board().querySelector('.lt-board-live')
    if (live === null) throw new Error(`${PREFIX} the board has no live region.`)
    return {
      live: live.getAttribute('aria-live'),
      hidden: live.getBoundingClientRect().width <= 1,
    }
  }

  /**
   * The inner markup of the board, without comments, without the space between tags and
   * without the generated `emberN` IDs: to compare two boards.
   */
  async markup(): Promise<string> {
    return this.#board()
      .innerHTML.replace(/<!--.*?-->/g, '')
      .replace(/>\s+</g, '><')
      .replace(/ember\d+/g, 'ember')
  }

  /** True when the board is the first element in its parent: no element renders before it. */
  async isFirstInParent(): Promise<boolean> {
    return this.#board().previousElementSibling === null
  }

  /** The role of the lane title, and whether it is the label of the lane (`aria-labelledby`). */
  async laneHeading(key: string): Promise<{ role: string | null; labelsLane: boolean }> {
    const lane = this.#lane(key)
    const title = lane.querySelector('.lt-board-lane-title')
    if (title === null) throw new Error(`${PREFIX} the lane "${key}" has no title.`)
    return {
      role: title.getAttribute('role'),
      labelsLane: title.id !== '' && lane.getAttribute('aria-labelledby') === title.id,
    }
  }

  /** The text of the pointer drag preview (`.lt-board-drag-preview`), or `null`. */
  async dragPreview(): Promise<string | null> {
    const preview = document.querySelector('.lt-board-drag-preview')
    return preview === null ? null : (preview.textContent ?? '').replace(/\s+/g, ' ').trim()
  }

  /** Starts a pointer drag of a card: `pointerdown` at its center, then a move of 10 px down. */
  async startDrag(cardId: string): Promise<void> {
    const card = this.#card(cardId)
    this.#dragAt = center(card)
    this.#dragId = cardId
    await this.#pointer(card, 'pointerdown', this.#dragAt)
    await this.#pointer(document.documentElement, 'pointermove', {
      ...this.#dragAt,
      clientY: this.#dragAt.clientY + 10,
    })
  }

  /**
   * Moves the pointer of the drag of `startDrag` to the drop place `toIndex` in `toLane` (the
   * index after the move). It does not drop: `endDrag` then drops the card there.
   * shortcut: the drop place must be rendered; scroll the lane first for a place far down.
   */
  async moveDrag(toLane: string, toIndex: number, toSwimlane?: string): Promise<void> {
    const cardId = this.#dragId
    if (this.#dragAt === undefined || cardId === undefined)
      throw new Error(`${PREFIX} no drag started.`)
    this.#dragAt = this.#dropPoint(
      this.#card(cardId),
      cardId,
      this.#lane(toLane, toSwimlane),
      toIndex,
    )
    await this.#pointer(document.documentElement, 'pointermove', this.#dragAt)
  }

  /** Ends the drag of `startDrag`: `pointerup` at the start point, or at the `moveDrag` point. */
  async endDrag(): Promise<void> {
    if (this.#dragAt === undefined) throw new Error(`${PREFIX} no drag started.`)
    await this.#pointer(document.documentElement, 'pointerup', this.#dragAt)
    this.#dragAt = undefined
    this.#dragId = undefined
  }

  #dragAt: Point | undefined
  #dragId: string | undefined

  /** How a pointer drag shows the drop place: `'gap'` with `@dropPlace='gap'`, else `'line'`. */
  async dropPlace(): Promise<'line' | 'gap'> {
    return this.#board().dataset['dropPlace'] === 'gap' ? 'gap' : 'line'
  }

  /** The phase of the pointer drag (`data-drag-phase`), or null with no drag. */
  async dragPhase(): Promise<'dragging' | 'dropping' | null> {
    const phase = this.#board().dataset['dragPhase']
    return phase === 'dragging' || phase === 'dropping' ? phase : null
  }

  /**
   * The state of the drag preview: `'lifted'` (`data-lifted`) while it follows the pointer,
   * `'dropping'` (`data-dropping`) in the put-down, or null with no preview.
   */
  async previewState(): Promise<'lifted' | 'dropping' | null> {
    const preview = this.#preview()
    if (preview === null) return null
    return preview.hasAttribute('data-dropping') ? 'dropping' : 'lifted'
  }

  /** The tilt of the drag preview (`--lt-board-drag-tilt`, from -1 to 1), or null. */
  async dragTilt(): Promise<number | null> {
    const preview = this.#preview()
    return preview === null
      ? null
      : Number(preview.style.getPropertyValue('--lt-board-drag-tilt') || 0)
  }

  /** The key of the lane that holds the drop place (`data-drop-target`), or null. */
  async dropTarget(): Promise<string | null> {
    return (
      this.#lanes().find(lane => lane.hasAttribute('data-drop-target'))?.dataset['lane'] ?? null
    )
  }

  /**
   * With `@dropPlace='gap'`: the lane (and the swimlane) of the slot (`.lt-board-drop-slot`), and
   * the index that a drop gives. Null when no slot shows.
   */
  async dropSlot(): Promise<{ lane: string; swimlane: string | undefined; index: number } | null> {
    const lane = this.#lanes().find(el => el.querySelector(':scope > .lt-board-drop-slot'))
    const slot = lane?.querySelector(':scope > .lt-board-drop-slot')
    if (lane === undefined || !slot) return null
    const top = slot.getBoundingClientRect().top
    // The cards above the slot, without the card that the drag moves.
    const cards = this.#options(lane).filter(el => !el.querySelector('[data-drag-source]'))
    const first = cards[0]
    const offset = first === undefined ? 0 : Number(first.dataset['index'])
    const source = this.#options(lane).find(el => el.querySelector('[data-drag-source]'))
    const skipped = source !== undefined && first !== undefined && this.#before(source, first)
    // The place where a card goes, also while a transition of the app moves it there.
    const above = cards.filter(el => {
      const box = el.getBoundingClientRect()
      const ratio = el.offsetHeight === 0 ? 1 : box.height / el.offsetHeight
      return box.top + this.#shift(el) * ratio < top - 1
    })
    return {
      lane: lane.dataset['lane'] ?? '',
      swimlane: lane.dataset['swimlane'],
      index: offset - (skipped ? 1 : 0) + above.length,
    }
  }

  /** The ID of the card that a pointer drag moves with the gap (`data-drag-source`), or null. */
  async dragSource(): Promise<string | null> {
    const card = this.#board().querySelector('.lt-board-card[data-drag-source]')
    return card?.closest<HTMLElement>('.lt-list-item')?.dataset['itemId'] ?? null
  }

  /** The ID of the card that was dropped a short time ago (`data-landed`), or null. */
  async landedCard(): Promise<string | null> {
    const card = this.#board().querySelector('.lt-board-card[data-landed]')
    return card?.closest<HTMLElement>('.lt-list-item')?.dataset['itemId'] ?? null
  }

  /**
   * With `@dropPlace='gap'`: the px that the board moves a card from its place in the lane (the
   * inline `transform` of its `.lt-board-card`). A card after the gap is lower (a positive
   * number). This is the end of the move, also while a transition of the app is in progress.
   */
  async cardShift(cardId: string): Promise<number> {
    return this.#shift(this.#card(cardId))
  }

  #shift(option: HTMLElement): number {
    const transform = option.querySelector<HTMLElement>('.lt-board-card')?.style.transform ?? ''
    return Number(/translateY\((-?[\d.]+)px\)/.exec(transform)?.[1] ?? 0)
  }

  #preview(): HTMLElement | null {
    return this.#board().querySelector<HTMLElement>(':scope > .lt-board-drag-preview')
  }

  #before(a: HTMLElement, b: HTMLElement): boolean {
    return Number(a.dataset['index']) < Number(b.dataset['index'])
  }

  /** True while a pointer drag shows its preview (`.lt-board-drag-preview`). */
  async isDragging(): Promise<boolean> {
    return document.querySelector('.lt-board-drag-preview') !== null
  }

  /**
   * Drags a card with the pointer to `toIndex` in `toLane` (the index after the move), and drops
   * it. On a board with swimlanes, `toSwimlane` gives the swimlane of the drop.
   * shortcut: the drop place must be rendered; scroll the lane first for a place far down.
   */
  async drag(cardId: string, toLane: string, toIndex: number, toSwimlane?: string): Promise<void> {
    const card = this.#card(cardId)
    const start = center(card)
    const target = this.#dropPoint(card, cardId, this.#lane(toLane, toSwimlane), toIndex)
    await this.#pointer(card, 'pointerdown', start)
    await this.#pointer(card, 'pointermove', { ...start, clientY: start.clientY + 5 })
    await this.#pointer(card, 'pointermove', target)
    await this.#pointer(card, 'pointerup', target)
  }

  /**
   * Focuses a card and presses the keys on the element with the focus, one at a time. The keys
   * are sent as given: for example `[' ', 'ArrowRight', ' ']` picks up, moves and drops.
   */
  async keyboardMove(cardId: string, keys: readonly string[]): Promise<void> {
    this.#card(cardId).focus()
    await this.press(...keys)
  }

  /** Presses the keys on the element with the focus, one at a time, as `keyboardMove` does. */
  async press(...keys: string[]): Promise<void> {
    for (const key of keys) {
      const target = document.activeElement ?? this.#board()
      for (const type of ['keydown', 'keyup']) {
        target.dispatchEvent(
          new KeyboardEvent(type, { key, bubbles: true, cancelable: true, composed: true }),
        )
      }
      // The board renders, then moves the focus to the card in a microtask.
      await this.self.waitFor('visible')
      await frame()
    }
  }

  /** The ID of the card with the focus, or null when no card of the board has it. */
  async focusedCard(): Promise<string | null> {
    const active = document.activeElement
    if (!(active instanceof HTMLElement) || !this.#board().contains(active)) return null
    return active.closest<HTMLElement>('.lt-list-item')?.dataset['itemId'] ?? null
  }

  /** The ID of the card that a keyboard move holds (`data-picked-up`), or null. */
  async pickedUpCard(): Promise<string | null> {
    const card = this.#board().querySelector<HTMLElement>('.lt-list-item[data-picked-up]')
    return card?.dataset['itemId'] ?? null
  }

  /** The 0-based place of a rendered card in its lane (`data-index`). */
  async cardIndex(cardId: string): Promise<number> {
    return Number(this.#card(cardId).dataset['index'])
  }

  /** A point that drops at `toIndex`: in the upper half of the card that is there now. */
  #dropPoint(card: HTMLElement, cardId: string, lane: HTMLElement, toIndex: number): Point {
    const sameLane = card.closest('.lt-board-lane') === lane
    const from = Number(card.dataset['index'])
    // The data-index of the card that the dropped card goes before.
    const before = sameLane && from <= toIndex ? toIndex + 1 : toIndex
    const options = this.#options(lane).filter(el => el.dataset['itemId'] !== cardId)
    const next = options.find(el => Number(el.dataset['index']) === before)
    if (next) {
      const box = next.getBoundingClientRect()
      return { clientX: box.left + box.width / 2, clientY: box.top + Math.min(2, box.height / 4) }
    }
    const prev = options.find(el => Number(el.dataset['index']) === before - 1)
    if (prev) {
      const box = prev.getBoundingClientRect()
      return { clientX: box.left + box.width / 2, clientY: box.bottom - 1 }
    }
    const scroller = lane.querySelector<HTMLElement>('.lt-list-scroller')
    if (options.length === 0 && toIndex === 0 && scroller) return center(scroller)
    const name = lane.dataset['lane'] ?? ''
    throw new Error(`${PREFIX} the place ${toIndex} in the lane "${name}" is not rendered.`)
  }

  async #pointer(target: Element, type: string, at: Point) {
    target.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        button: 0,
        bubbles: true,
        cancelable: true,
        composed: true,
        ...at,
      }),
    )
    await this.self.waitFor('visible')
  }

  /**
   * The board element, for the actions that the harnessed `Query` API does not have. This works
   * only with an in-page driver.
   */
  #board(): HTMLElement {
    if (globalThis.document === undefined) {
      throw new Error(`${PREFIX} this action needs an in-page driver (ember or dom).`)
    }
    const host = this._scope.findLast(selector => selector.type === 'role')
    const name = host?.type === 'role' ? host.options?.name : undefined
    // shortcut: finds the board in the whole document, not in the parent scope.
    const boards = [...document.querySelectorAll<HTMLElement>('.lt-board[role="region"]')].filter(
      board => {
        const label = board.getAttribute('aria-label') ?? ''
        if (name === undefined) return true
        return name instanceof RegExp ? name.test(label) : label === name
      },
    )
    if (boards.length !== 1) throw new Error(`${PREFIX} expected 1 board named "${String(name)}".`)
    return boards[0]!
  }

  /** The lanes of this board, not of a board in a card. With swimlanes, the lanes of each row. */
  #lanes(): HTMLElement[] {
    const board = this.#board()
    return [...board.querySelectorAll<HTMLElement>('.lt-board-lane')].filter(
      lane => lane.closest('.lt-board') === board,
    )
  }

  #swimlanes(): HTMLElement[] {
    return [...this.#board().querySelectorAll<HTMLElement>(':scope > .lt-board-swimlane')]
  }

  #lane(key: string, swimlane?: string): HTMLElement {
    const lane = this.#lanes().find(
      el =>
        el.dataset['lane'] === key &&
        (swimlane === undefined || el.dataset['swimlane'] === swimlane),
    )
    if (lane !== undefined) return lane
    const where = swimlane === undefined ? '' : ` in the swimlane "${swimlane}"`
    throw new Error(`${PREFIX} the board has no lane "${key}"${where}.`)
  }

  #options(lane: HTMLElement): HTMLElement[] {
    return [...lane.querySelectorAll<HTMLElement>('.lt-list-item')].sort(
      (a, b) => Number(a.dataset['index']) - Number(b.dataset['index']),
    )
  }

  #card(id: string): HTMLElement {
    const card = this.#board().querySelector<HTMLElement>(
      `.lt-board-lane .lt-list-item[data-item-id="${CSS.escape(id)}"]`,
    )
    if (card === null) throw new Error(`${PREFIX} the card "${id}" is not rendered.`)
    return card
  }
}

function text(el: Element | null): string {
  return el?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
}

function center(el: Element): Point {
  const box = el.getBoundingClientRect()
  return { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }
}
