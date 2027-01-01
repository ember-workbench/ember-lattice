// Sparklines: small SVG charts in a grid cell. They keep no state, so they are `cheap` cells
// that can reuse row slots. Put one in `meta.lattice.cell` of a column whose value is an array
// of numbers.
import Component from '@glimmer/component'
import { getOwner } from '@ember/owner'
import is from '@sindresorhus/is'
import type { TOC } from '@ember/component/template-only'
import { latticeLocale } from '@ember-lattice/core'
import type { LatticeLocale, LatticeLocaleTextOverride } from '@ember-lattice/core'

export type SparklineType = 'line' | 'area' | 'bar' | 'column'

export interface SparklineSignature {
  Args: {
    /** An array of numbers. Other items are ignored. */
    value: unknown
    type?: SparklineType
    /** Locale text that replaces the owner text for this sparkline. */
    localeText?: LatticeLocaleTextOverride
    /** The locale of the numbers. Default: the owner locale. */
    locale?: string
  }
  Element: SVGSVGElement
}

const W = 100
const H = 24
const PAD = 2

const numbersOf = (value: unknown): number[] =>
  is.array(value) ? value.filter((v): v is number => is.number(v) && Number.isFinite(v)) : []

/**
 * The accessible name of a sparkline: the minimum, the maximum and the last value, in the locale
 * (default: the English text and the runtime locale).
 */
export function sparklineLabel(
  value: unknown,
  l: LatticeLocale = latticeLocale(undefined),
): string {
  const nums = numbersOf(value)
  if (nums.length === 0) return l.t('charts.sparkline.noData')
  const number = new Intl.NumberFormat(l.locale, { maximumFractionDigits: 2 })
  const [min, max, last] = [Math.min(...nums), Math.max(...nums), nums.at(-1)!].map(n =>
    number.format(n),
  )
  return l.t('charts.sparkline.label', { min: min!, max: max!, last: last! })
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** A linear scale from [lo, hi] to [to, from], flat in the middle when lo = hi. */
const scale = (lo: number, hi: number, from: number, to: number) => (v: number) =>
  hi === lo ? (from + to) / 2 : from + ((hi - v) / (hi - lo)) * (to - from)

export class Sparkline extends Component<SparklineSignature> {
  get nums() {
    return numbersOf(this.args.value)
  }

  get type(): SparklineType {
    return this.args.type ?? 'line'
  }

  get label() {
    return sparklineLabel(
      this.args.value,
      latticeLocale(getOwner(this), this.args.localeText, this.args.locale),
    )
  }

  get isLinear() {
    return this.type === 'line' || this.type === 'area'
  }

  get points(): Array<[number, number]> {
    const nums = this.nums
    const y = scale(Math.min(...nums), Math.max(...nums), PAD, H - PAD)
    const step = nums.length > 1 ? (W - 2 * PAD) / (nums.length - 1) : 0
    return nums.map((v, i) => [nums.length > 1 ? PAD + i * step : W / 2, y(v)])
  }

  /** One value has no line: it shows as a dot. */
  get dot() {
    const [x, y] = this.points[0] ?? [0, 0]
    return this.isLinear && this.nums.length === 1 ? { x, y } : undefined
  }

  get linePath() {
    if (!this.isLinear || this.nums.length < 2) return undefined
    return 'M' + this.points.map(([x, y]) => `${x},${y}`).join('L')
  }

  get areaPath() {
    const line = this.linePath
    if (this.type !== 'area' || !line) return undefined
    const xs = this.points.map(([x]) => x)
    return `${line}L${xs.at(-1)},${H}L${xs[0]},${H}Z`
  }

  /** Columns go up (or down) from the zero line; bars go right (or left) from it. */
  get rects(): Rect[] {
    if (this.isLinear) return []
    const nums = this.nums
    const lo = Math.min(0, ...nums)
    const hi = Math.max(0, ...nums)
    const columns = this.type === 'column'
    const band = (columns ? W : H) / nums.length
    // For bars the value runs along x, so the scale goes from right to left.
    const at = columns ? scale(lo, hi, PAD, H - PAD) : scale(lo, hi, W - PAD, PAD)
    const zero = at(0)
    return nums.map((v, i) => {
      const start = Math.min(at(v), zero)
      const length = Math.max(Math.abs(at(v) - zero), 0.5)
      const across = i * band + band * 0.1
      return columns
        ? { x: across, y: start, width: band * 0.8, height: length }
        : { x: start, y: across, width: length, height: band * 0.8 }
    })
  }

  <template>
    <svg
      class='lt-sparkline lt-sparkline-{{this.type}}'
      role='img'
      aria-label={{this.label}}
      viewBox='0 0 100 24'
      preserveAspectRatio='none'
      width='100%'
      height='20'
      {{! eslint-disable-next-line ember/template-no-inline-styles -- The chart must show without a style sheet. }}
      style='display:block;color:var(--chart-1, currentColor)'
      ...attributes
    >
      {{#if this.areaPath}}
        <path
          class='lt-sparkline-area'
          d={{this.areaPath}}
          fill='currentColor'
          fill-opacity='0.2'
          stroke='none'
        />
      {{/if}}
      {{#if this.linePath}}
        <path
          class='lt-sparkline-line'
          d={{this.linePath}}
          fill='none'
          stroke='currentColor'
          stroke-width='1.5'
          vector-effect='non-scaling-stroke'
        />
      {{/if}}
      {{#if this.dot}}
        <circle cx={{this.dot.x}} cy={{this.dot.y}} r='2' fill='currentColor' />
      {{/if}}
      {{#each this.rects as |box|}}
        <rect
          x={{box.x}}
          y={{box.y}}
          width={{box.width}}
          height={{box.height}}
          fill='currentColor'
        />
      {{/each}}
    </svg>
  </template>
}

/** The cell signature: a full cell of `LatticeGrid` gets more arguments; it reads `value`. */
interface CellSignature {
  Args: { value: unknown }
  Element: SVGSVGElement
}

export const LineSparkline: TOC<CellSignature> = <template>
  <Sparkline @value={{@value}} @type='line' ...attributes />
</template>

export const AreaSparkline: TOC<CellSignature> = <template>
  <Sparkline @value={{@value}} @type='area' ...attributes />
</template>

export const BarSparkline: TOC<CellSignature> = <template>
  <Sparkline @value={{@value}} @type='bar' ...attributes />
</template>

export const ColumnSparkline: TOC<CellSignature> = <template>
  <Sparkline @value={{@value}} @type='column' ...attributes />
</template>
