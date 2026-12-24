// Editing: the locale text of the live-region messages and the rich select (ADR 0024), and the
// locale of the column type parse.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import { GridEditHarness } from '@ember-lattice/test-support'
import { constructTable, setLatticeLocale } from '@ember-lattice/core'
import type { ColumnDef } from '@ember-lattice/core'
import type { GridColumn, GridRow } from '@ember-lattice/ember'
import { LatticeGrid } from '@ember-lattice/ember'
import { EditController, RichSelect } from '@ember-lattice/editing'
import ItemColumns from 'test-app/editing/item-columns'
import {
  EditableItems,
  editFeatures,
  itemId,
  keepRanges,
  rangeFeatures,
} from 'test-app/editing/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

module('Editing | locale', function (hooks) {
  setupRenderingTest(hooks)

  test('the owner text replaces the save and paste announcements', async function () {
    setLatticeLocale(this.owner, {
      text: {
        'editing.savedCell': '{column} gespeichert',
        'editing.pastedCells.other': '{count} Zellen eingefügt.',
        'editing.refusedValues.one': '{count} Wert abgelehnt.',
      },
    })
    const items = new EditableItems()
    const editing = new EditController({ owner: this.owner, onCellEdit: items.onCellEdit })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{32}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Items')
    await grid.edit(0, 'name', 'Bolt')
    await grid.editMessage().should.equal('Name gespeichert')
    await grid.paste('A\t5\nB\tx', { rowIndex: 2, column: 'name' })
    await grid.editMessage().should.equal('3 Zellen eingefügt. 1 Wert abgelehnt.')
    await a11yAuditChecked()
  })

  test('the rich select list takes its aria-label from the owner text', async function () {
    setLatticeLocale(this.owner, { text: { 'editing.richSelect.options': 'Optionen' } })
    const onChange = () => {}
    const options = ['A', 'B']
    await render(
      <template>
        <RichSelect
          @id="pick"
          @name="pick"
          @type="custom"
          @value={{null}}
          @onChange={{onChange}}
          @options={{options}}
          aria-label="Pick"
        />
      </template>,
    )
    await createQuery(ember(), [], role('listbox', { name: 'Optionen' })).should.not.be.absent()
    await a11yAuditChecked()
  })

  test('the owner locale goes to the column type parse of a pasted value', function (assert) {
    setLatticeLocale(this.owner, { locale: 'de-DE' })
    const numberType = {
      name: 'number',
      format: (v: unknown, locale?: string) => new Intl.NumberFormat(locale).format(Number(v)),
      parse: (text: string, locale?: string) =>
        Number(locale === 'de-DE' ? text.replaceAll('.', '') : text.replaceAll(',', '')),
    }
    const columns: Array<ColumnDef<typeof editFeatures, { qty: number }>> = [
      { id: 'qty', header: 'Qty', accessorKey: 'qty', meta: { columnType: numberType } },
    ]
    const table = constructTable({ features: editFeatures, columns, data: [{ qty: 1 }] })
    const editing = new EditController({ owner: this.owner })
    const row = table.getRowModel().rows[0] as unknown as GridRow
    const column = table.getColumn('qty') as unknown as GridColumn
    assert.strictEqual(editing.parse({ row, column }, '1.500'), 1500)
  })
})
