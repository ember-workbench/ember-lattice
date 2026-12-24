// @ember-lattice/export in the browser: a real table into the export model, and `download`.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { createQuery, role, text } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { fn } from '@ember/helper'
import { on } from '@ember/modifier'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import './solid.css'
import { download, fromTable, toCsv } from '@ember-lattice/export'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridEngineTable } from '@ember-lattice/ember'
import SalesColumns from 'test-app/charts/sales-columns'
import {
  REGION_SALES,
  SALES,
  dollars,
  features,
  groupedFeatures,
  salesId,
} from 'test-app/charts/fixtures'
import { renderedTable } from 'test-app/grid/table-of'

module('Charts | export download', function (hooks) {
  setupRenderingTest(hooks)

  test('a button exports the table as CSV, and the browser gets a file', async function (assert) {
    const bySales = { sorting: [{ id: 'sales', desc: true }] }
    const saved: Array<{ name: string; href: string; text: Promise<string> }> = []
    // Read the blob URL in the click: `download` releases it in a later task.
    const capture = (event: MouseEvent) => {
      if (!(event.target instanceof HTMLAnchorElement)) return
      const { download: name, href } = event.target
      saved.push({ name, href, text: fetch(href).then(response => response.text()) })
      event.preventDefault()
    }
    document.addEventListener('click', capture, true)
    const save = (table: GridEngineTable) => {
      const csv = toCsv(fromTable(table), { eol: '\n' })
      download(new Blob([csv], { type: 'text/csv' }), 'sales.csv')
    }
    try {
      await render(
        <template>
          <LatticeGrid
            @data={{SALES}}
            @getRowId={{salesId}}
            @features={{features}}
            @initialState={{bySales}}
            @label="Monthly sales"
            @rowHeight={{32}}
          >
            <:columns as |g|><SalesColumns @g={{g}} /></:columns>
            <:toolbar as |grid|>
              <button type="button" {{on "click" (fn save grid.table)}}>Export CSV</button>
            </:toolbar>
          </LatticeGrid>
        </template>,
      )
      await createQuery(ember(), [], role('button', { name: 'Export CSV' })).click()
    } finally {
      document.removeEventListener('click', capture, true)
    }
    assert.strictEqual(saved.length, 1)
    assert.strictEqual(saved[0]!.name, 'sales.csv')
    assert.true(saved[0]!.href.startsWith('blob:'))
    // The link is removed.
    await createQuery(ember(), [], role('link')).should.be.absent()
    const text = await saved[0]!.text
    assert.strictEqual(
      text.split('\n').slice(0, 3).join('\n'),
      `Month,Sales,Cost,Trend\nFeb,305,200,"'-2,4,0"\nMar,237,120,`,
    )
    await a11yAuditChecked()
  })

  test('a grouped table: group rows with their level and aggregate, and a totals row', async function (assert) {
    const host = LatticeGrid.stateHost()
    const grouped = { grouping: ['region'], expanded: true }
    await render(
      <template>
        <LatticeGrid
          @data={{REGION_SALES}}
          @features={{groupedFeatures}}
          @initialState={{grouped}}
          @stateHost={{host}}
          @label="Sales by region"
          @rowHeight={{32}}
          as |g|
        >
          <g.Column @id="region" @label="Region" />
          <g.Column @id="month" @label="Month" />
          <g.Column @id="sales" @label="Sales" @aggregate="sum" @format={{dollars}} />
        </LatticeGrid>
      </template>,
    )
    const sheet = fromTable(renderedTable(host), { totals: true })
    assert.deepEqual(
      sheet.rows.map(row => [row.group, row.level, row.cells.map(cell => cell.text)]),
      [
        [true, 0, ['East', '', '$30']],
        [false, 1, ['East', 'Jan', '$10']],
        [false, 1, ['East', 'Feb', '$20']],
        [true, 0, ['West', '', '$5']],
        [false, 1, ['West', 'Jan', '$5']],
      ],
    )
    assert.deepEqual(
      sheet.totals?.map(cell => cell.text),
      ['', '', '$35'],
    )
    const csv = toCsv(sheet)
    await render(
      <template>
        <pre class="solid">{{csv}}</pre>
      </template>,
    )
    await createQuery(ember(), [], text(/Region,Month,Sales/)).should.not.be.absent()
    await a11yAuditChecked()
  })
})
