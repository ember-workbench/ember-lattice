// LatticeGrid: the cell ranges of the engine on the rows that the grid shows. The engine counts
// all its rows. The grid can show fewer rows (an external filter, a page) or more (detail rows).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import type { TOC } from '@ember/component/template-only'
import { createPaginatedRowModel, rowPaginationFeature } from '@ember-lattice/core'
import { GridEditHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridRow } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import ItemColumns from 'test-app/editing/item-columns'
import { EditableItems, itemId, keepRanges, rangeFeatures } from 'test-app/editing/fixtures'
import type { Item } from 'test-app/editing/fixtures'

const grid = () => GridEditHarness.named(ember(), 'Items')
/** Hides the first three items, and the item with 60. */
const lateItems = (row: GridRow) => {
  const { qty } = row.original as Item
  return qty > 30 && qty !== 60
}
const pages = {
  ...rangeFeatures,
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
}
const secondPage = { pagination: { pageIndex: 1, pageSize: 3 } }

const Detail: TOC<{ Args: { row: GridRow } }> = <template>
  <div style="block-size: 60px">Detail of {{@row.id}}</div>
</template>

module('Grid | ranges on the rows of the grid', function (hooks) {
  setupRenderingTest(hooks)

  test('with @externalFilter, a range is on the rows that show', async function (assert) {
    const items = new EditableItems(8)
    const editing = new EditController({ onCellEdit: items.onCellEdit })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @externalFilter={{lateItems}}
          @editing={{editing}}
          @label="Items"
          @rowHeight={{32}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const g = grid()
    await g.cell(1, 'name').focus()
    await g.press('ArrowRight')
    assert.deepEqual(await g.rangeCells(), ['1:qty'])
    await g.extend('ArrowUp')
    assert.deepEqual(await g.rangeCells(), ['0:qty', '1:qty'])
    assert.strictEqual((await g.copy()).text, '40\n50')
    await g.press('ArrowDown')
    assert.deepEqual(await g.rangeCells(), ['2:qty'], 'the row after the hidden row')
    await g.press('ArrowUp')
    await g.paste('1\n2')
    assert.deepEqual(
      items.rows.map(item => item.qty),
      [10, 20, 30, 40, 1, 60, 2, 80],
      'a paste writes the rows that show',
    )
    await a11yAuditChecked()
  })

  test('with an open detail row, a range skips the detail row', async function (assert) {
    const items = new EditableItems(5)
    const editing = new EditController({ onCellEdit: items.onCellEdit })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @editing={{editing}}
          @detailRow={{Detail}}
          @label="Items"
          @rowHeight={{32}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const g = grid()
    await g.cell(0, 'name').toggleGroup()
    // The rows: item 0, its detail row, item 1, item 2.
    await g.cell(2, 'name').focus()
    await g.press('ArrowRight')
    assert.deepEqual(await g.rangeCells(), ['2:qty'])
    await g.extend('ArrowUp')
    assert.deepEqual(await g.rangeCells(), ['0:qty', '2:qty'])
    assert.strictEqual((await g.copy()).text, '10\n20', 'no line for the detail row')
    await g.paste('1\n2\n3')
    assert.deepEqual(
      items.rows.map(item => item.qty),
      [1, 2, 3, 40, 50],
      'a paste skips the detail row',
    )
    await a11yAuditChecked()
  })

  test('on the second page, a range is on the rows of the page', async function (assert) {
    const items = new EditableItems(5)
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{pages}}
          @initialState={{secondPage}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{32}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const g = grid()
    await g.cell(0, 'name').focus()
    await g.press('ArrowRight')
    assert.deepEqual(await g.rangeCells(), ['0:qty'])
    await g.extend('ArrowDown')
    assert.deepEqual(await g.rangeCells(), ['0:qty', '1:qty'])
    assert.strictEqual((await g.copy()).text, '40\n50')
    await a11yAuditChecked()
  })
})
