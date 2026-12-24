// LatticeGrid: the locale text (ADR 0024). The owner settings and the `@localeText` arg replace
// an aria-label and the live-region text, and the owner locale reaches the column type format.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridHarness } from '@ember-lattice/test-support'
import { constructTable, setLatticeLocale } from '@ember-lattice/core'
import type { ColumnDef } from '@ember-lattice/core'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows, features } from 'test-app/grid/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const orders = () => GridHarness.named(ember(), 'Orders')

module('Grid | locale', function (hooks) {
  setupRenderingTest(hooks)

  test('the owner text replaces an aria-label, the sort announcement and the row count', async function () {
    setLatticeLocale(this.owner, {
      locale: 'de-DE',
      text: {
        'grid.resizeColumn': '{column} anpassen',
        'grid.sortedDescending': 'Sortiert nach {column}, absteigend',
        'grid.rowCount.other': '{count} Zeilen',
      },
    })
    const data = demoRows(1200)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    await grid.header('c1').resizeLabel().should.equal('Column 1 anpassen')
    // The count is in the locale.
    await grid.live().should.deep.include({ count: '1.200 Zeilen' })
    await grid.header('c0').toggleSort()
    await grid.live().should.deep.include({ message: 'Sortiert nach Column 0, absteigend' })
    await a11yAuditChecked()
  })

  test('the live regions have names from the locale text', async function () {
    setLatticeLocale(this.owner, {
      text: { 'grid.messages': 'Tabellenmeldungen', 'grid.status': 'Tabellenstatus' },
    })
    const data = demoRows(0)
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    await grid.live().should.deep.include({ label: 'Tabellenmeldungen' })
    await grid.overlayMessage().should.eql({ text: 'No rows', label: 'Tabellenstatus' })
    await a11yAuditChecked()
  })

  test('the @localeText arg replaces the owner text, and an RTL grid keeps its direction', async function () {
    setLatticeLocale(this.owner, { text: { 'grid.resizeColumn': 'Owner {column}' } })
    const data = demoRows(3)
    const text = {
      'grid.resizeColumn': 'Local {column}',
      'grid.sortedDescending': 'Local sort: {column}',
    }
    await render(
      <template>
        <LatticeGrid
          @data={{data}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          @localeText={{text}}
          dir="rtl"
          as |g|
        >
          <DemoColumns @g={{g}} @count={{2}} />
        </LatticeGrid>
      </template>,
    )
    const grid = orders()
    await grid.header('c1').resizeLabel().should.equal('Local Column 1')
    await grid.header('c0').toggleSort()
    await grid.live().should.deep.include({ message: 'Local sort: Column 0' })
    await grid.rootLayout().should.deep.include({ dir: 'rtl' })
    await a11yAuditChecked()
  })

  test('the owner locale goes to the column type format', async function () {
    setLatticeLocale(this.owner, { locale: 'de-DE' })
    const numberType = {
      name: 'number',
      format: (v: unknown, locale?: string) => new Intl.NumberFormat(locale).format(Number(v)),
      parse: (text: string) => Number(text),
    }
    const columns: Array<ColumnDef<typeof features, { qty: number }>> = [
      { id: 'qty', header: 'Qty', accessorKey: 'qty', meta: { columnType: numberType } },
    ]
    const table = constructTable({ features, columns, data: [{ qty: 1500.5 }] })
    await render(
      <template><LatticeGrid @table={{table}} @label="Orders" @rowHeight={{32}} /></template>,
    )
    await orders().cell(0, 'qty').text().should.equal('1.500,5')
    await a11yAuditChecked()
  })
})
