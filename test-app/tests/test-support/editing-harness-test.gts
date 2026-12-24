// GridEditHarness and RowEditorHarness drive a real LatticeGrid with an EditController: an edit,
// the popup editor, the clipboard, the fill handle, undo and redo, and the full-row edit.
import { module, test } from 'qunit'
import * as QUnit from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { install } from '@harnessed-ts/qunit'
import { LatticeGrid } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import { GridEditHarness, RowEditorHarness } from '@ember-lattice/test-support'
import ItemColumns from 'test-app/editing/item-columns'
import { EditableItems, itemId, keepRanges, rangeFeatures } from 'test-app/editing/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

install(QUnit)

module('Test support | GridEditHarness', function (hooks) {
  setupRenderingTest(hooks)

  test('edits a cell, announces the save, and undoes and redoes it', async function (assert) {
    const items = new EditableItems()
    const editing = new EditController({ onCellEdit: items.onCellEdit })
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
    await grid.openEditor(0, 'name')
    assert.true(await grid.isEditorOpen())
    assert.true(await grid.isEditorFocused('name'))
    assert.strictEqual(await grid.editor('name').inputValue(), 'Item 0')
    await grid.editor('name').press('Escape')
    assert.false(await grid.isEditorOpen())

    await grid.edit(0, 'name', 'Bolt')
    await assert.harness(grid.cell(0, 'name')).readsAs('Bolt')
    assert.strictEqual(await grid.editMessage(), 'Saved Name')
    assert.true(await grid.isFocused(1, 'name'), 'the focus moves down')
    await grid.undo()
    await assert.harness(grid.cell(0, 'name')).readsAs('Item 0')
    await grid.redo()
    await assert.harness(grid.cell(0, 'name')).readsAs('Bolt')
    await grid.undo()
    await grid.redo({ shift: true })
    await assert.harness(grid.cell(0, 'name')).readsAs('Bolt')
    await a11yAuditChecked()
  })

  test('opens a popup editor under the cell', async function (assert) {
    const items = new EditableItems(5)
    const popup = ['name']
    const editing = new EditController({ onCellEdit: items.onCellEdit })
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
          <ItemColumns @g={{g}} @popup={{popup}} />
        </LatticeGrid>
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Items')
    await grid.openEditor(1, 'name')
    assert.strictEqual(await grid.editorMode(), 'popup')
    assert.strictEqual(await grid.editorState(), 'editing')
    assert.true(await grid.isEditorFocused(), 'the focus is in the editor')
    const editor = await grid.editorBounds()
    const cell = await grid.cell(1, 'name').self.boundingBox()
    assert.true(Math.abs(editor.y - (cell.y + cell.height)) < 1, 'under the cell')
    assert.false(await grid.isEditorOffscreen())
    await grid.editor('name').press('Escape')
    await a11yAuditChecked()
  })

  test('copies, pastes, cuts and drags the fill handle', async function (assert) {
    const items = new EditableItems(6)
    items.write('i0', 'qty', 5)
    items.write('i1', 'qty', 7)
    const editing = new EditController({ onCellEdit: items.onCellEdit })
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
    await grid.cell(0, 'name').focus()
    await grid.extend('ArrowRight')
    const copy = await grid.copy()
    assert.true(copy.handled)
    assert.strictEqual(copy.text, 'Item 0\t5')
    assert.strictEqual(copy.html, '<table><tr><td>Item 0</td><td>5</td></tr></table>')

    await grid.paste('9', { rowIndex: 3, column: 'qty' })
    await assert.harness(grid.cell(3, 'qty')).readsAs('9')
    await grid.cell(3, 'due').click()
    const cut = await grid.cut()
    assert.strictEqual(cut.text, '2026-01-04')
    await assert.harness(grid.cell(3, 'due')).readsAs('')

    await grid.cell(0, 'qty').click()
    await grid.extend('ArrowDown')
    assert.deepEqual(await grid.fillHandle(), { rowIndex: 1, column: 'qty', hidden: true })
    await grid.dragFill(2, 'qty')
    await assert.harness(grid.cell(2, 'qty')).readsAs('9')
    await a11yAuditChecked()
  })

  test('dragRange selects the cells; pageSelectionText and editorControlStyle read the page', async function (assert) {
    const items = new EditableItems(4)
    const editing = new EditController({ onCellEdit: items.onCellEdit })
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
    await grid.dragRange(0, 'name', 1, 'qty')
    assert.deepEqual(await grid.rangeCells(), ['0:name', '0:qty', '1:name', '1:qty'])
    assert.strictEqual(typeof (await grid.pageSelectionText()), 'string')
    await grid.openEditor(2, 'name')
    assert.notStrictEqual((await grid.editorControlStyle()).display, 'none')
    await grid.press('Escape')
    await a11yAuditChecked()
  })

  test('fillDown and fillRight press Ctrl+D and Ctrl+R on the active cell', async function (assert) {
    const items = new EditableItems(3)
    items.write('i0', 'qty', 5)
    items.write('i1', 'name', 8)
    const editing = new EditController({ onCellEdit: items.onCellEdit })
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
    await grid.cell(1, 'qty').click()
    await grid.fillDown()
    await assert.harness(grid.cell(1, 'qty')).readsAs('5', 'one cell takes the row above')
    await grid.fillRight()
    await assert.harness(grid.cell(1, 'qty')).readsAs('8', 'one cell takes the inline start')
    await a11yAuditChecked()
  })
})

module('Test support | RowEditorHarness', function (hooks) {
  setupRenderingTest(hooks)

  test('reads and fills the fields of a row edit; saves, cancels, and reads errors', async function (assert) {
    const items = new EditableItems()
    const editing = new EditController({ onCellEdit: items.onCellEdit, rowEdit: true })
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
    const row = RowEditorHarness.named(ember(), 'Edit row 1')
    await assert.harness(row).isAbsent()
    await grid.openEditor(0, 'qty')
    await assert.harness(row).isPresent()
    await assert.harness(RowEditorHarness.any(ember())).isPresent()
    assert.strictEqual((await row.fieldNames()).length, 5)
    assert.strictEqual(await row.focusedField(), 'Qty')
    assert.strictEqual(await row.field('Name').inputValue(), 'Item 0')
    await row.fill('Name', 'Bolt')
    await row.save('Name')
    await assert.harness(row).isAbsent()
    assert.strictEqual(items.rows[0]!.name, 'Bolt')

    await grid.openEditor(0, 'name')
    await row.fill('Name', 'Nut')
    await row.cancel('Name')
    assert.strictEqual(items.rows[0]!.name, 'Bolt', 'Escape writes nothing')
    await grid.openEditor(0, 'name')
    await row.fill('Name', '')
    await row.save('Name')
    assert.deepEqual(await row.errors(), ['Name: A name is required'])
    await row.cancel('Name')
    await a11yAuditChecked()
  })
})
