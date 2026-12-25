// The data table of a chart: a screen reader gets the values from it.
import { htmlSafe } from '@ember/template'
import type { TOC } from '@ember/component/template-only'

export interface DataTableRow {
  category: string
  /** A text for each series. */
  values: string[]
}

/** The data table is for screen readers only: it is not visible. */
const HIDDEN = htmlSafe(
  'position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap',
)

export const DataTable: TOC<{
  Args: { label: string; category: string; series: string[]; rows: DataTableRow[] }
}> = <template>
  {{~! The white space in the table is a part of the DOM of the chart. ~}}
  {{~! prettier-ignore ~}}
  <table class='lt-chart-data' style={{HIDDEN}}>
      <caption>{{@label}}</caption>
      <thead>
        <tr>
          <th scope='col'>{{@category}}</th>
          {{#each @series as |name|}}
            <th scope='col'>{{name}}</th>
          {{/each}}
        </tr>
      </thead>
      <tbody>
        {{#each @rows as |row|}}
          <tr>
            <th scope='row'>{{row.category}}</th>
            {{#each row.values as |value|}}
              <td>{{value}}</td>
            {{/each}}
          </tr>
        {{/each}}
      </tbody>
    </table>
</template>
