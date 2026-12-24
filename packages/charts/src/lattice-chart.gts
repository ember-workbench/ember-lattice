// An integrated chart: the rows of a Lattice table, drawn by @ember-joinery/chart.
//
// Two forms give the series. The engine form gives `@columns` (and `@category`). The template
// form (ADR 0028, FR-11) declares them in the block: `<c.Category>` and one `<c.Series>` for each
// series, with its label and its color (`./declarations.gts`).
//
// The rows come from `@table` (for example the table of a grid), or from `@data`: plain rows, and
// each column reads the key of its id.
import Component from '@glimmer/component'
import { cached } from '@glimmer/tracking'
import { assert } from '@ember/debug'
import { getOwner } from '@ember/owner'
import { guidFor } from '@ember/object/internals'
import { htmlSafe } from '@ember/template'
import is from '@sindresorhus/is'
import { latticeLocale } from '@ember-lattice/core'
import type { LatticeLocaleTextOverride } from '@ember-lattice/core'
import { ChartContainer } from '@ember-joinery/chart'
import type { ChartConfig } from '@ember-joinery/chart'
import { DeclareMode, chartRegistry } from './declarations.gts'
import type { ChartDeclarations, DeclaredPart } from './declarations.gts'

/** The parts of a `@ember-lattice/core` table that the chart reads. */
export interface ChartColumn {
  id: string
  columnDef: { header?: unknown }
}

export interface ChartRow {
  id: string
  getValue(columnId: string): unknown
}

export interface ChartTable {
  getRowModel(): { rows: ReadonlyArray<ChartRow> }
  getAllLeafColumns(): ReadonlyArray<ChartColumn>
  getVisibleLeafColumns?(): ReadonlyArray<ChartColumn>
}

export type LatticeChartType = 'line' | 'area' | 'bar'

export interface LatticeChartSignature {
  Args: {
    /** The rows of a table: the chart follows its sort, its filter and its groups. */
    table?: ChartTable
    /**
     * The template form: plain rows. Each column reads the key of its id. The row id is the `id`
     * key, as text, or the index. Give `@table` or `@data`, not both.
     */
    data?: ReadonlyArray<object>
    /**
     * The engine form: the ids of the number columns, one series for each. With no `@columns`,
     * the block declares the series (`<c.Series>`).
     */
    columns?: ReadonlyArray<string>
    type: LatticeChartType
    /** The chart's name: the caption and the SVG title. */
    label: string
    /**
     * The column of the x-axis labels, or `<c.Category>`. Default: the first visible column that
     * is not a series.
     */
    category?: string
    /** A selected range: only these rows, in table order. Default: all the current rows. */
    rowIds?: ReadonlyArray<string>
    /** Locale text that replaces the owner text for this chart. */
    localeText?: LatticeLocaleTextOverride
    /** The locale of the description and the numbers. Default: the owner locale. */
    locale?: string
  }
  Blocks: {
    /** The template form: `<c.Category>` and one `<c.Series>` for each series. No element. */
    default: [ChartDeclarations]
  }
  Element: HTMLElement
}

/** The name, the color and the data key of a series. */
interface SeriesInfo {
  key: string
  label: string
  color: string
}

/** The data key of the x-axis labels. A column id cannot start with `__lattice`. */
const CATEGORY = '__lattice_category'

/** An id that can be a part of a CSS variable: `--color-<id>`. */
const CSS_NAME = /^[\w\u0080-\uffff-]+$/

/** The data table is for screen readers only: it is not visible. */
const HIDDEN = htmlSafe(
  'position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap',
)

export default class LatticeChart extends Component<LatticeChartSignature> {
  CATEGORY = CATEGORY
  HIDDEN = HIDDEN
  captionId = `${guidFor(this)}-caption`

  /** The template form: the declarations of the block. */
  registry = chartRegistry()

  // Nothing reads the registry before the declarations block, which renders before the
  // `figure`: a registration writes tracked state (ADR 0028).

  /** `@table`, or with `@data`, a table of the rows. */
  get table(): ChartTable {
    const { table, data, label } = this.args
    assert(`LatticeChart "${label}": give @table or @data, not both`, !table || !data)
    const rows = table ?? this.rows
    assert(`LatticeChart "${label}": give @table or @data`, rows !== undefined)
    return rows
  }

  /** With `@data`: the rows as a chart table. The columns are the keys of the first row. */
  @cached get rows(): ChartTable | undefined {
    const data = this.args.data
    if (data === undefined) return undefined
    const rows = data.map((datum, index) => {
      const record = datum as Record<string, unknown>
      const id = record['id']
      return {
        id: is.string(id) || is.number(id) ? String(id) : String(index),
        getValue: (key: string) => record[key],
      }
    })
    const columns = Object.keys(data[0] ?? {}).map(id => ({ id, columnDef: {} }))
    return { getRowModel: () => ({ rows }), getAllLeafColumns: () => columns }
  }

  /** The declarations of one kind, in template order. */
  private declared(kind: DeclaredPart['kind']): DeclaredPart[] {
    return this.registry.items.filter(part => part.kind === kind)
  }

  /** The ids of the series columns: `@columns`, or the `<c.Series>` declarations. */
  @cached get seriesIds(): ReadonlyArray<string> {
    const declared = this.declared('series').map(part => part.column)
    const columns = this.args.columns
    if (columns !== undefined) {
      assert(
        `LatticeChart "${this.args.label}": give @columns or <c.Series>, not both`,
        declared.length === 0,
      )
      return columns
    }
    const twice = declared.filter((id, i) => declared.indexOf(id) !== i)
    assert(
      `LatticeChart "${this.args.label}": two series have the column "${twice.join('", "')}"`,
      twice.length === 0,
    )
    return declared
  }

  /** The data key of each series: the column id, or a safe key when CSS cannot read the id. */
  get seriesKeys(): string[] {
    return this.seriesIds.map((id, i) => (CSS_NAME.test(id) ? id : `__lattice_series_${i}`))
  }

  /**
   * The name and the color of each series: the `@label` and the `@color` of its declaration, or
   * the column header and the chart token of its place.
   */
  get seriesInfo(): SeriesInfo[] {
    const parts = new Map(this.declared('series').map(part => [part.column, part]))
    const declared = this.args.columns === undefined
    return this.seriesIds.map((id, i) => {
      const part = declared ? parts.get(id) : undefined
      return {
        key: this.seriesKeys[i]!,
        label: part?.label ?? this.headerOf(id),
        color: part?.color ?? `var(--chart-${(i % 5) + 1})`,
      }
    })
  }

  get l() {
    return latticeLocale(getOwner(this), this.args.localeText, this.args.locale)
  }

  /** The header text of a column, or its id. */
  headerOf = (id: string) => {
    const header = this.table.getAllLeafColumns().find(c => c.id === id)?.columnDef.header
    return is.string(header) ? header : id
  }

  get seriesNames(): string[] {
    return this.seriesInfo.map(series => series.label)
  }

  get categoryName(): string {
    const category = this.category
    const label = this.declared('category')[0]?.label
    if (label !== undefined) return label
    return category ? this.headerOf(category) : this.l.t('charts.chart.category')
  }

  /** The SVG `<desc>`: the kind, the series, the category and the number of points. */
  get description(): string {
    const l = this.l
    return l.t('charts.chart.description', {
      type: l.t(`charts.chart.${this.args.type}`),
      series: new Intl.ListFormat(l.locale, { type: 'conjunction' }).format(this.seriesNames),
      category: this.categoryName,
      points: l.plural('charts.chart.points', this.data.length),
    })
  }

  /** The rows of the data table: the category, then a text for each series. */
  get tableRows(): { category: string; values: string[] }[] {
    const number = new Intl.NumberFormat(this.l.locale)
    return this.data.map(datum => ({
      category: String(datum[CATEGORY]),
      values: this.seriesKeys.map(key => {
        const value = datum[key]
        return is.number(value) ? number.format(value) : ''
      }),
    }))
  }

  get columns() {
    const table = this.table
    return table.getVisibleLeafColumns?.() ?? table.getAllLeafColumns()
  }

  /** The column of the x-axis labels: `@category`, `<c.Category>`, or the first other column. */
  get category() {
    const declared = this.declared('category')
    assert(
      `LatticeChart "${this.args.label}": give @category or <c.Category>, not both`,
      this.args.category === undefined || declared.length === 0,
    )
    assert(`LatticeChart "${this.args.label}": give one <c.Category>`, declared.length <= 1)
    const series = this.seriesIds
    return (
      this.args.category ??
      declared[0]?.column ??
      this.columns.find(c => !series.includes(c.id))?.id
    )
  }

  get config(): ChartConfig {
    return Object.fromEntries(
      this.seriesInfo.map(series => [series.key, { label: series.label, color: series.color }]),
    )
  }

  get series() {
    return this.seriesKeys.map(key => ({ key, color: `var(--color-${key})` }))
  }

  get data() {
    const ids = this.args.rowIds ? new Set(this.args.rowIds) : undefined
    const category = this.category
    const series = this.seriesIds
    const keys = this.seriesKeys
    return this.table
      .getRowModel()
      .rows.filter(row => !ids || ids.has(row.id))
      .map(row => {
        const datum: Record<string, unknown> = {
          [CATEGORY]: category ? String(row.getValue(category) ?? '') : row.id,
        }
        series.forEach((id, i) => {
          const value = row.getValue(id)
          datum[keys[i]!] = is.number(value) ? value : null
        })
        return datum
      })
  }

  get isBar() {
    return this.args.type === 'bar'
  }

  get isArea() {
    return this.args.type === 'area'
  }

  <template>
    {{~! The template form (ADR 0028): the declarations render first, and render no element. ~}}
    {{~#if (has-block)~}}
      <DeclareMode @registry={{this.registry}} as |c|>{{yield c}}</DeclareMode>
    {{~/if~}}
    <figure class='lt-chart' aria-labelledby={{this.captionId}} ...attributes>
      <figcaption class='lt-chart-caption' id={{this.captionId}}>{{@label}}</figcaption>
      <ChartContainer @config={{this.config}} as |chart|>
        {{#if this.isBar}}
          <chart.BarChart @data={{this.data}} @title={{@label}} @desc={{this.description}} as |c|>
            <c.CartesianGrid @vertical={{false}} />
            <c.XAxis @dataKey={{this.CATEGORY}} />
            <c.YAxis />
            <c.ChartTooltip />
            {{#each this.series as |s|}}
              <c.Bar @dataKey={{s.key}} @fill={{s.color}} />
            {{/each}}
          </chart.BarChart>
        {{else if this.isArea}}
          <chart.AreaChart @data={{this.data}} @title={{@label}} @desc={{this.description}} as |c|>
            <c.CartesianGrid @vertical={{false}} />
            <c.XAxis @dataKey={{this.CATEGORY}} />
            <c.YAxis />
            <c.ChartTooltip />
            {{#each this.series as |s|}}
              <c.Area @dataKey={{s.key}} @fill={{s.color}} @stroke={{s.color}} />
            {{/each}}
          </chart.AreaChart>
        {{else}}
          <chart.LineChart @data={{this.data}} @title={{@label}} @desc={{this.description}} as |c|>
            <c.CartesianGrid @vertical={{false}} />
            <c.XAxis @dataKey={{this.CATEGORY}} />
            <c.YAxis />
            <c.ChartTooltip />
            {{#each this.series as |s|}}
              <c.Line @dataKey={{s.key}} @stroke={{s.color}} />
            {{/each}}
          </chart.LineChart>
        {{/if}}
      </ChartContainer>
      <table class='lt-chart-data' style={{this.HIDDEN}}>
        <caption>{{@label}}</caption>
        <thead>
          <tr>
            <th scope='col'>{{this.categoryName}}</th>
            {{#each this.seriesNames as |name|}}
              <th scope='col'>{{name}}</th>
            {{/each}}
          </tr>
        </thead>
        <tbody>
          {{#each this.tableRows as |row|}}
            <tr>
              <th scope='row'>{{row.category}}</th>
              {{#each row.values as |value|}}
                <td>{{value}}</td>
              {{/each}}
            </tr>
          {{/each}}
        </tbody>
      </table>
    </figure>
  </template>
}
