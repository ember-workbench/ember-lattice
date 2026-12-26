// Editing: ranges and the clipboard with a `@rowModel` (server rows, contract section 9). The
// grid owns the range. A copy takes the loaded rows; a paste into rows that are not loaded is
// refused, and the live region says so.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridEditHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridRow, GridRowModel, GridTable } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import ItemColumns from 'test-app/editing/item-columns'
import { EditableItems, itemId, keepRanges, rangeFeatures } from 'test-app/editing/fixtures'
import type { Item } from 'test-app/editing/fixtures'

/** A row model of ten rows of the item grid. Only the first five are loaded. */
function halfLoaded(items: EditableItems) {
  /** True for a row of an item. The grid gets the row type from the model. */
  const isItemRow = (row: GridRow | undefined): row is GridRow & { readonly original: Item } =>
    items.rows.some(item => item === row?.original)
  return (table: GridTable): GridRowModel<Item> => ({
    rowCount: 10,
    displayCount: 10,
    rowAt: (index: number) => {
      const row = table.getRowModel().rows[index]
      return index < 5 && isItemRow(row) ? row : undefined
    },
    setRange: () => {},
  })
}

module('Editing | ranges with server rows', function (hooks) {
  setupRenderingTest(hooks)

  test('Shift+arrows make a range over the loaded rows; a paste into unloaded rows is refused', async function (assert) {
    const items = new EditableItems(5)
    const model = halfLoaded(items)
    const editing = new EditController({ onCellEdit: items.onCellEdit })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @rowModel={{model}}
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
    await grid.cell(0, 'name').focus()
    await grid.extend('ArrowDown')
    await grid.extend('ArrowDown')
    await grid.extend('ArrowRight')
    assert.strictEqual(await grid.self.attribute('aria-multiselectable'), 'true')
    assert.strictEqual((await grid.rangeCells()).length, 6, 'a 3 by 2 range')
    const copied = await grid.copy()
    assert.strictEqual(copied.text, 'Item 0\t10\nItem 1\t20\nItem 2\t30')

    await grid.press('ArrowDown')
    await grid.press('ArrowDown')
    await grid.press('ArrowDown')
    assert.strictEqual((await grid.rangeCells()).length, 1, 'a move ends the range')
    await grid.paste('A\nB\nC')
    assert.strictEqual(await grid.liveMessage(), 'Paste refused: some rows are not loaded.')
    assert.deepEqual(
      items.rows.map(item => item.name),
      ['Item 0', 'Item 1', 'Item 2', 'Item 3', 'Item 4'],
      'no value is written',
    )
    await grid.paste('A\nB')
    assert.deepEqual(
      items.rows.map(item => item.name),
      ['Item 0', 'Item 1', 'Item 2', 'A', 'B'],
      'a paste into loaded rows is written',
    )
    await a11yAuditChecked()
  })

  test('a paste with a quote in a cell counts each line for the check of the loaded rows', async function (assert) {
    const items = new EditableItems(5)
    const model = halfLoaded(items)
    const editing = new EditController({ onCellEdit: items.onCellEdit })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @rowModel={{model}}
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
    await grid.cell(4, 'name').focus()
    await grid.paste('5" pipe\n6" pipe')
    assert.strictEqual(await grid.liveMessage(), 'Paste refused: some rows are not loaded.')
    assert.strictEqual(items.rows[4]?.name, 'Item 4', 'no value is written')
    await a11yAuditChecked()
  })
})
