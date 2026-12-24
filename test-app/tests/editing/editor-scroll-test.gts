// Editing: the editor follows its cell when the grid scrolls (ADR 0012, ADR 0002 amendment 1).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, waitUntil } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridEditHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import ItemColumns from 'test-app/editing/item-columns'
import { EditableItems, itemId, keepRanges, rangeFeatures } from 'test-app/editing/fixtures'
import { until } from 'test-app/tests/helpers/until'

module('Editing | editor and scroll', function (hooks) {
  setupRenderingTest(hooks)

  test('the editor moves with its cell; out of the view it is clipped, and it keeps the focus', async function (assert) {
    const items = new EditableItems(200)
    const editing = new EditController({ onCellEdit: items.onCellEdit })
    await render(
      <template>
        <div style="block-size: 320px; display: grid">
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
        </div>
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Items')
    const onCell = async () =>
      Math.abs((await grid.editorBounds()).y - (await grid.cell(3, 'name').self.boundingBox()).y) <
      1
    await grid.openEditor(3, 'name')
    await grid.scrollToRow(2)
    await waitUntil(onCell, { timeout: 1000 })
    assert.false(await grid.isEditorOffscreen())
    await grid.scrollToRow(100)
    await waitUntil(() => grid.isEditorOffscreen(), { timeout: 1000 })
    assert.true(await grid.isEditorFocused('name'), 'the control keeps the focus')
    assert.true(await grid.isRowHeld(3), 'the row is held')
    await grid.scrollToRow(0)
    await until(async () => !(await grid.isEditorOffscreen()), { timeout: 1000 })
    assert.true(await onCell(), 'back on the cell')
    await a11yAuditChecked()
  })
})
