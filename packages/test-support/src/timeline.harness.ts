import { ComponentHarness, Harness, createQuery, role, timeoutFor } from '@harnessed-ts/core'
import type { EnvConfig, Query, Selector, WaitOptions } from '@harnessed-ts/core'
import { LazyQuery } from './lazy-query.ts'

const PREFIX = '@ember-lattice/test-support:'

const frame = () => new Promise(resolve => requestAnimationFrame(resolve))

/** The start and the end of a bar on the axis. */
export interface TimelineSpan {
  start: number
  end: number
}

/** A link from the end of a blocker to the start of the bar that waits on it. */
export interface TimelineLink {
  from: string
  to: string
}

/** A mark of the band: its value, its label and its shape. */
export interface TimelineBandMark {
  at: number
  label: string
  shape: string
}

/** The band of the foot row. */
export interface TimelineBandRead {
  label: string
  from: number
  to: number
  marks: TimelineBandMark[]
}

/**
 * The Lattice timeline (`role=grid`, ADR 0031). Use `TimelineHarness.named(env, label)` to find a
 * timeline by its accessible name. A bar is a `gridcell` with `data-bar-id`. The reads see the
 * rendered rows only: the timeline renders the rows near the view.
 */
@Harness({ host: role('grid') })
export class TimelineHarness extends ComponentHarness {
  /** The timeline with this accessible name (`aria-label`). */
  static named<T extends TimelineHarness>(
    this: new (env: EnvConfig, parentScope?: readonly Selector[]) => T,
    env: EnvConfig,
    label: string,
    parentScope: readonly Selector[] = [],
  ): T {
    const timeline = new this(env, parentScope)
    timeline._scope = [...parentScope, role('grid', { name: label })]
    return timeline
  }

  #cells(): Query {
    return createQuery(this._env, this._scope, role('gridcell'))
  }

  /** The rendered bar cells, in the order of their rows. */
  async #bars(): Promise<Array<{ id: string; cell: Query }>> {
    const cells = await this.#cells().map(async cell => ({
      id: await cell.attribute('data-bar-id'),
      cell,
    }))
    const bars = cells.filter((bar): bar is { id: string; cell: Query } => bar.id !== null)
    return bars
  }

  /** The number of bars in the timeline (`data-bar-count`), rendered or not. */
  async barCount(): Promise<number> {
    return Number(await this.self.attribute('data-bar-count'))
  }

  /**
   * The IDs of the rendered bars, in the order of the rows. The rows of a virtual grid are not in
   * the DOM order, so the order comes from the `aria-rowindex` of each row.
   */
  async renderedBarIds(): Promise<string[]> {
    const rows = await this.#rowOrder()
    const ids = (await this.#bars()).map(bar => bar.id)
    return ids.sort((a, b) => (rows.get(a) ?? 0) - (rows.get(b) ?? 0))
  }

  /** The `aria-rowindex` of the row of each rendered bar, by bar ID. */
  async #rowOrder(): Promise<Map<string, number>> {
    const rows = createQuery(this._env, this._scope, role('row'))
    const pairs = await rows.map(async row => ({
      id: await row.attribute('data-row-id'),
      at: Number(await row.attribute('aria-rowindex')),
    }))
    return new Map(pairs.filter(pair => pair.id !== null).map(pair => [pair.id!, pair.at]))
  }

  /** The cell of the bar with this ID. It is absent when its row is not rendered. */
  bar(id: string): Query {
    return new LazyQuery(this._scope, role('gridcell'), async () => {
      const found = (await this.#bars()).find(bar => bar.id === id)
      return found?.cell
    })
  }

  /** The text of the title of the row of a bar, with its spaces made one. */
  async rowTitle(id: string): Promise<string> {
    const row = this.#grid().querySelector(`[data-row-id="${CSS.escape(id)}"]`)
    const header = row?.querySelector('[role="rowheader"]')
    if (!header) throw new Error(`${PREFIX} the bar "${id}" is not rendered.`)
    return (header.textContent ?? '').replace(/\s+/g, ' ').trim()
  }

  /** The accessible text of a bar (its `aria-label`). */
  async barText(id: string): Promise<string> {
    return (await this.bar(id).attribute('aria-label')) ?? ''
  }

  /** The start and the end of a bar on the axis. */
  async barSpan(id: string): Promise<TimelineSpan> {
    const bar = this.bar(id)
    return {
      start: Number(await bar.attribute('data-start')),
      end: Number(await bar.attribute('data-end')),
    }
  }

  /** The tone of a bar (`data-tone`), or null. */
  async tone(id: string): Promise<string | null> {
    return this.bar(id).attribute('data-tone')
  }

  /** True when a bar is on the critical path (`data-critical`). */
  async isCritical(id: string): Promise<boolean> {
    return (await this.bar(id).attribute('data-critical')) !== null
  }

  /** The range line of a bar, or null when it has none. */
  async range(id: string): Promise<{ from: number; to: number } | null> {
    const cell = this.#cell(id)
    const range = cell.querySelector('.lt-timeline-range')
    if (range === null) return null
    return {
      from: Number(range.getAttribute('data-from')),
      to: Number(range.getAttribute('data-to')),
    }
  }

  /** The names of the rendered group rows, in the order of the rows. */
  async groups(): Promise<string[]> {
    return [...this.#grid().querySelectorAll('[role="row"]')]
      .filter(row => row.querySelector('[role="rowheader"][aria-colspan="2"]') !== null)
      .sort(
        (a, b) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')),
      )
      .map(row => row.textContent?.trim() ?? '')
  }

  /** The links between the rendered rows, in the order of the bars that wait. */
  async links(): Promise<TimelineLink[]> {
    return [...this.#grid().querySelectorAll('[data-link]')].map(link => ({
      from: link.getAttribute('data-from') ?? '',
      to: link.getAttribute('data-to') ?? '',
    }))
  }

  /** The labels of the rendered ticks of the axis, in order. */
  async ticks(): Promise<string[]> {
    return [...this.#grid().querySelectorAll('.lt-timeline-tick')]
      .map(tick => ({ text: tick.textContent?.trim() ?? '', x: tick.getBoundingClientRect().x }))
      .sort((a, b) => a.x - b.x)
      .map(tick => tick.text)
  }

  /** The band of the foot row, or null when the timeline has none. */
  async band(): Promise<TimelineBandRead | null> {
    const grid = this.#grid()
    const cell = grid.querySelector('.lt-timeline-band-cell')
    if (cell === null) return null
    const label = grid.querySelector('.lt-timeline-band-label')?.textContent?.trim() ?? ''
    const marks = [...cell.querySelectorAll('.lt-timeline-mark')].map(mark => ({
      at: Number(mark.getAttribute('data-at')),
      label: mark.textContent?.trim() ?? '',
      shape: mark.getAttribute('data-shape') ?? 'line',
    }))
    return {
      label,
      from: Number(cell.getAttribute('data-from')),
      to: Number(cell.getAttribute('data-to')),
      marks,
    }
  }

  /** The ID of the bar that is the tab stop (`tabindex=0`), or null. */
  async activeBarId(): Promise<string | null> {
    for (const bar of await this.#bars()) {
      if ((await bar.cell.attribute('tabindex')) === '0') return bar.id
    }
    return null
  }

  /** The ID of the bar with the focus, or null. This read needs an in-page driver. */
  async focusedBarId(): Promise<string | null> {
    const active = this.#grid().ownerDocument.activeElement
    if (!(active instanceof HTMLElement) || !this.#grid().contains(active)) return null
    return active.dataset['barId'] ?? null
  }

  /** The ID of the selected bar (`aria-selected=true`), or null. */
  async selectedBarId(): Promise<string | null> {
    for (const bar of await this.#bars()) {
      if ((await bar.cell.attribute('aria-selected')) === 'true') return bar.id
    }
    return null
  }

  /** Clicks a bar: it gets the focus, and the timeline calls `@onSelect`. */
  async select(id: string, options?: WaitOptions): Promise<void> {
    await this.bar(id).click(options)
  }

  /** Presses a key on the bar with the focus. */
  async press(key: string, options?: WaitOptions): Promise<void> {
    const id = await this.focusedBarId()
    if (id === null) throw new Error(`${PREFIX} no bar of the timeline has the focus.`)
    await this.bar(id).press(key, options)
  }

  /**
   * Scrolls until the bar renders, then puts its row at the top of the view. The harness does
   * not know where a bar is that is not rendered, so it scans from the top, one view at a time.
   */
  async scrollToBar(id: string, options?: WaitOptions): Promise<void> {
    const scroller = this.#scroller()
    const deadline = Date.now() + timeoutFor(options?.timeout)
    const selector = `[data-row-id="${CSS.escape(id)}"]`
    const rendered = () => {
      const row = scroller.querySelector<HTMLElement>(selector)
      return row !== null && row.dataset['held'] === undefined ? row : null
    }
    if (rendered() === null) await this.#scrollTo(scroller, 0, options)
    while (rendered() === null) {
      const max = scroller.scrollHeight - scroller.clientHeight
      if (Date.now() > deadline || scroller.scrollTop >= max) {
        throw new Error(`${PREFIX} the bar "${id}" did not render.`)
      }
      await this.#scrollTo(
        scroller,
        Math.min(scroller.scrollTop + scroller.clientHeight, max),
        options,
      )
    }
    const row = rendered()
    const head = scroller.querySelector<HTMLElement>('.lt-timeline-head')
    if (row === null) return
    const box = scroller.getBoundingClientRect()
    const ratio = scroller.clientHeight > 0 ? box.height / scroller.clientHeight : 1
    const headHeight = head?.getBoundingClientRect().height ?? 0
    const delta = (row.getBoundingClientRect().top - box.top - headHeight) / (ratio || 1)
    await this.#scrollTo(scroller, scroller.scrollTop + delta, options)
  }

  async #scrollTo(scroller: HTMLElement, top: number, options?: WaitOptions) {
    scroller.scrollTop = top
    await frame()
    await frame()
    await this.self.waitFor('visible', options)
  }

  /** The cell of a rendered bar. This read needs an in-page driver. */
  #cell(id: string): HTMLElement {
    const cell = this.#grid().querySelector<HTMLElement>(`[data-bar-id="${CSS.escape(id)}"]`)
    if (cell === null) throw new Error(`${PREFIX} the bar "${id}" is not rendered.`)
    return cell
  }

  #scroller(): HTMLElement {
    const scroller = this.#grid().querySelector<HTMLElement>('.lt-timeline-scroller')
    if (scroller === null) throw new Error(`${PREFIX} the timeline has no scroller.`)
    return scroller
  }

  /**
   * The grid element, for the reads that the harnessed `Query` API does not have. This works only
   * with an in-page driver (`@harnessed-ts/ember`, `@harnessed-ts/dom`).
   */
  #grid(): HTMLElement {
    if (globalThis.document === undefined) {
      throw new Error(`${PREFIX} this read needs an in-page driver (ember or dom).`)
    }
    const host = this._scope.findLast(selector => selector.type === 'role')
    const name = host?.type === 'role' ? host.options?.name : undefined
    // shortcut: finds the grid in the whole document, not in the parent scope; scope it if pages show two timelines with one name.
    const grids = [...document.querySelectorAll<HTMLElement>('.lt-timeline[role="grid"]')].filter(
      grid => {
        const label = grid.getAttribute('aria-label') ?? ''
        if (name === undefined) return true
        return name instanceof RegExp ? name.test(label) : label === name
      },
    )
    if (grids.length !== 1) {
      throw new Error(
        `${PREFIX} expected 1 timeline named "${String(name)}", found ${grids.length}.`,
      )
    }
    return grids[0]!
  }
}
