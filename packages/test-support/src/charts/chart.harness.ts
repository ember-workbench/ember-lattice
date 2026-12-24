import { ComponentHarness, Harness, role } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { PREFIX, pageDocument } from '../in-page.ts'

/** The kinds of series that `LatticeChart` draws. */
export type ChartSeriesKind = 'line' | 'area' | 'bar'

const textOf = (el: Element) => el.textContent?.trim() ?? ''

const SERIES: Record<ChartSeriesKind, string> = {
  line: '.recharts-line',
  area: '.recharts-area',
  bar: '.recharts-bar',
}

/**
 * A Lattice chart (`LatticeChart`, or the chart of a `RangeChart`): a `figure` whose accessible
 * name is its caption (`@label`, through `aria-labelledby`). Use `ChartHarness.named(env, label)`.
 * The chart data is read from its data table, as a screen reader gets it. The reads need an
 * in-page driver (`@harnessed-ts/ember`, `@harnessed-ts/dom`).
 *
 * shortcut: `xTicks`, `yTicks`, `seriesCount`, `barCount` and `seriesColors` read the drawing
 * that `@ember-joinery/chart` makes (recharts class names, `data-test-jn-part`): the data table
 * has no pixels, no thinned ticks, no series kind and no colors. Use the Joinery chart harness
 * when test-support can depend on Joinery.
 */
@Harness({ host: role('figure') })
export class ChartHarness extends ComponentHarness {
  #label: string | undefined

  /** The chart with this caption. */
  static named<T extends ChartHarness>(
    this: new (env: EnvConfig, parentScope?: readonly Selector[]) => T,
    env: EnvConfig,
    label: string,
    parentScope: readonly Selector[] = [],
  ): T {
    const chart = new this(env, parentScope)
    chart._scope = [...parentScope, role('figure', { name: label })]
    ;(chart as ChartHarness).#label = label
    return chart
  }

  /** True when the chart is the first element in its parent: no element renders before it. */
  async isFirstInParent(): Promise<boolean> {
    return this.#figure().previousElementSibling === null
  }

  /** The caption text: the element that names the figure (`aria-labelledby`). */
  async caption(): Promise<string> {
    const id = this.#figure().getAttribute('aria-labelledby') ?? ''
    return pageDocument().getElementById(id)?.textContent?.trim() ?? ''
  }

  /** The accessible name of the chart drawing: the `<title>` of its SVG. */
  async title(): Promise<string> {
    return this.#svg().querySelector(':scope > title')?.textContent?.trim() ?? ''
  }

  /** The accessible description of the chart drawing: the `<desc>` of its SVG, or ''. */
  async description(): Promise<string> {
    return this.#svg().querySelector(':scope > desc')?.textContent?.trim() ?? ''
  }

  /** The names of the series: the column headers of the data table after the first. */
  async series(): Promise<string[]> {
    return [...this.#table().querySelectorAll('thead th')].slice(1).map(textOf)
  }

  /** The categories (the x-axis values): the row headers of the data table. */
  async categories(): Promise<string[]> {
    return [...this.#table().querySelectorAll('tbody th')].map(textOf)
  }

  /** The values of the data table: a row for each category, a text for each series. */
  async values(): Promise<string[][]> {
    return [...this.#table().querySelectorAll('tbody tr')].map(row =>
      [...row.querySelectorAll('td')].map(textOf),
    )
  }

  /** The labels drawn on the x-axis, in order. */
  async xTicks(): Promise<string[]> {
    return this.#texts('[data-test-jn-part="xAxis-labels"] text')
  }

  /** The labels drawn on the y-axis, in order. */
  async yTicks(): Promise<string[]> {
    return this.#texts('[data-test-jn-part="yAxis-labels"] text')
  }

  /** The number of series of a kind: one for each column of the chart. */
  async seriesCount(kind: ChartSeriesKind): Promise<number> {
    return this.#svg().querySelectorAll(SERIES[kind]).length
  }

  /** The number of drawn bars: one for each row and bar series. */
  async barCount(): Promise<number> {
    return this.#svg().querySelectorAll('.recharts-bar-rectangle').length
  }

  /**
   * The color of each series, in order, as the browser computes it (`rgb(…)`): the fill of the
   * first bar of a bar series or of the area of an area series, and the stroke of a line. A
   * series with no drawn shape gives ''.
   */
  async seriesColors(): Promise<string[]> {
    const series = this.#svg().querySelectorAll('.recharts-bar, .recharts-area, .recharts-line')
    return [...series].map(el => {
      const line = el.classList.contains('recharts-line')
      const shape = el.querySelector(
        line ? '.recharts-line-curve' : '.recharts-bar-rectangle path, .recharts-area-area',
      )
      if (shape === null) return ''
      const style = getComputedStyle(shape)
      return line ? style.stroke : style.fill
    })
  }

  #texts(selector: string): string[] {
    return [...this.#figure().querySelectorAll(selector)].map(el => el.textContent?.trim() ?? '')
  }

  /** The figure whose caption (`aria-labelledby`) has the label. */
  #figure(): HTMLElement {
    const doc = pageDocument()
    const figures = [...doc.querySelectorAll<HTMLElement>('[role="figure"], figure')].filter(
      figure => {
        const id = figure.getAttribute('aria-labelledby')
        const name = id ? doc.getElementById(id)?.textContent?.trim() : undefined
        return this.#label === undefined || name === this.#label
      },
    )
    if (figures.length !== 1) {
      throw new Error(`${PREFIX} expected 1 chart named "${this.#label}", found ${figures.length}.`)
    }
    return figures[0]!
  }

  /** The data table of the chart (`role=table`). */
  #table(): HTMLTableElement {
    const table = this.#figure().querySelector('table')
    if (table === null) throw new Error(`${PREFIX} the chart "${this.#label}" has no data table.`)
    return table
  }

  #svg(): SVGSVGElement {
    const svg = this.#figure().querySelector<SVGSVGElement>('svg.recharts-surface')
    if (svg === null) throw new Error(`${PREFIX} the chart "${this.#label}" has no drawing.`)
    return svg
  }
}
