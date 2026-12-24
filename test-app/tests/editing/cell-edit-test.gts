// Editing: cell edit through the grid keys, Formwright controls in `.lt-overlay` (plan section 7).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, settled } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import type { BoundingBox } from '@harnessed-ts/core'
import { GridEditHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridRow } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import ItemColumns from 'test-app/editing/item-columns'
import { EditableItems, itemId, keepRanges, rangeFeatures } from 'test-app/editing/fixtures'

const ROW_H = 32
/** True when two boxes have the same top left corner (within 1px). */
const sameCorner = (a: BoundingBox, b: BoundingBox) =>
  Math.abs(a.y - b.y) < 1 && Math.abs(a.x - b.x) < 1

module('Editing | cell edit', function (hooks) {
  setupRenderingTest(hooks)

  test('Enter opens a Formwright editor in the overlay; Enter commits, saves and moves down', async function (assert) {
    const grid = GridEditHarness.named(ember(), 'Items')
    const items = new EditableItems()
    const calls: string[] = []
    const editing = new EditController({
      onCellEdit: (row: GridRow, columnId: string, value: unknown) => {
        calls.push(`${row.id}/${columnId}=${String(value)}`)
        return items.onCellEdit(row, columnId, value)
      },
    })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{ROW_H}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.openEditor(0, 'name')
    await grid.isEditorOpen().should.be.true()
    // The editor is outside role=grid.
    await grid.isEditorInGrid().should.be.false()
    assert.strictEqual(await grid.editor('name').inputValue(), 'Item 0')
    await grid.isEditorFocused('name').should.be.true()
    assert.strictEqual(await grid.editor('name').attribute('aria-label'), 'Name')
    // The cell keeps aria-selected.
    await grid.cell(0, 'name').isInRange().should.be.true()
    const box = await grid.editorBounds()
    assert.true(sameCorner(box, await grid.cell(0, 'name').self.boundingBox()), 'it is on the cell')
    await a11yAuditChecked()

    await grid.editor('name').fill('Renamed')
    await grid.pressInEditor('Enter')
    await grid.isEditorOpen().should.be.false()
    assert.deepEqual(calls, ['i0/name=Renamed'])
    await grid.cell(0, 'name').text().should.equal('Renamed')
    // The focus moves down to the next cell.
    await grid.cell(1, 'name').isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('F2 opens the editor, and Escape cancels and gives focus back to the cell', async function (assert) {
    const grid = GridEditHarness.named(ember(), 'Items')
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
          @rowHeight={{ROW_H}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.openEditor(1, 'qty', 'F2')
    assert.strictEqual(await grid.editor('qty').attribute('type'), 'number')
    await grid.editor('qty').fill('7')
    await grid.pressInEditor('Escape')
    await grid.isEditorOpen().should.be.false()
    // The value did not change.
    await grid.cell(1, 'qty').text().should.equal('20')
    await grid.cell(1, 'qty').isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('a typed key starts the edit and replaces the value; Tab commits and moves right', async function (assert) {
    const grid = GridEditHarness.named(ember(), 'Items')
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
          @rowHeight={{ROW_H}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.openEditor(2, 'qty', '5')
    // The key replaces the value.
    assert.strictEqual(await grid.editor('qty').inputValue(), '5')
    await grid.pressInEditor('Tab')
    await grid.cell(2, 'qty').text().should.equal('5')
    // Tab moves right.
    await grid.cell(2, 'due').isFocused().should.be.true()
    await grid.cell(2, 'due').press('Enter')
    assert.strictEqual(await grid.editor('due').attribute('type'), 'date')
    await grid.pressInEditor('Tab', { shiftKey: true })
    // Shift+Tab moves left.
    await grid.cell(2, 'qty').isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('the column schema validates: an invalid value keeps the editor open with the error', async function (assert) {
    const grid = GridEditHarness.named(ember(), 'Items')
    const items = new EditableItems()
    let saves = 0
    const editing = new EditController({
      onCellEdit: (row: GridRow, columnId: string, value: unknown) => {
        saves++
        return items.onCellEdit(row, columnId, value)
      },
    })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{ROW_H}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.openEditor(0, 'name')
    await grid.editor('name').fill('  ')
    await grid.pressInEditor('Enter')
    // The editor stays open.
    await grid.isEditorOpen().should.be.true()
    await grid.editorState().should.equal('editing')
    assert.strictEqual(await grid.editor('name').attribute('aria-invalid'), 'true')
    await grid.editorErrors().should.eql(['A name is required'])
    assert.strictEqual(saves, 0, 'no save')
    await a11yAuditChecked()
    await grid.pressInEditor('Escape')
    await grid.cell(0, 'name').text().should.equal('Item 0')
  })

  test('the save is optimistic, and a rejected save rolls the value back', async function (assert) {
    const grid = GridEditHarness.named(ember(), 'Items')
    const items = new EditableItems()
    let reject: (reason: Error) => void = () => {}
    const editing = new EditController({
      onCellEdit: () =>
        new Promise<void>((_, no) => {
          reject = no
        }),
    })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{ROW_H}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.edit(0, 'name', 'Optimistic')
    // The new value shows before the save ends.
    await grid.cell(0, 'name').text().should.equal('Optimistic')
    reject(new Error('no'))
    await settled()
    // The value rolls back.
    await grid.cell(0, 'name').text().should.equal('Item 0')
    assert.strictEqual(editing.lastError, 'no')
    await a11yAuditChecked()
  })

  test('select and checkbox columns use the Formwright select and checkbox controls', async function (assert) {
    const grid = GridEditHarness.named(ember(), 'Items')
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
          @rowHeight={{ROW_H}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.openEditor(0, 'status')
    // The select shows the choices of the column.
    await grid.editorOptions().should.eql(['', 'open', 'held', 'closed'])
    await grid.editor('status').fill('held')
    await grid.pressInEditor('Enter')
    await grid.cell(0, 'status').text().should.equal('held')
    await grid.openEditor(0, 'done')
    assert.strictEqual(await grid.editor('done').attribute('type'), 'checkbox')
    assert.true(await grid.editor('done').isChecked())
    await a11yAuditChecked()
    await grid.pressInEditor('Escape')
    await grid.cell(0, 'code').press('Enter')
    // A column with no editor does not edit.
    await grid.isEditorOpen().should.be.false()
  })

  test('a press on another cell commits the edit; an invalid edit stays on its own cell', async function (assert) {
    const grid = GridEditHarness.named(ember(), 'Items')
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
          @rowHeight={{ROW_H}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.openEditor(0, 'name')
    await grid.editor('name').fill('Pressed away')
    await grid.mouseDown(2, 'qty')
    await grid.cell(2, 'qty').focus()
    // The press commits.
    await grid.isEditorOpen().should.be.false()
    await grid.cell(0, 'name').text().should.equal('Pressed away')

    await grid.openEditor(0, 'name')
    await grid.editor('name').fill('')
    await grid.mouseDown(2, 'qty')
    await grid.cell(2, 'qty').focus()
    // An invalid value keeps the editor open.
    await grid.isEditorOpen().should.be.true()
    const box = await grid.editorBounds()
    assert.true(sameCorner(box, await grid.cell(0, 'name').self.boundingBox()), 'on its own cell')
    await grid.editor('name').press('Escape')
    // Escape gives the focus back to the edited cell.
    await grid.cell(0, 'name').isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('a rejected save leaves no undo step', async function (assert) {
    const grid = GridEditHarness.named(ember(), 'Items')
    const items = new EditableItems()
    let saves = 0
    const editing = new EditController({
      onCellEdit: () => {
        saves++
        return Promise.reject(new Error('down'))
      },
    })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{ROW_H}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.edit(0, 'name', 'Lost')
    await settled()
    await grid.cell(1, 'name').press('Z', { ctrlKey: true })
    assert.strictEqual(saves, 1, 'Ctrl+Z writes nothing')
    await grid.cell(0, 'name').text().should.equal('Item 0')
    await a11yAuditChecked()
  })

  test('with a mutate function, the save sends update ops, and an error result rolls back', async function (assert) {
    const grid = GridEditHarness.named(ember(), 'Items')
    const items = new EditableItems()
    const ops: unknown[] = []
    const editing = new EditController({
      mutate: batch => {
        ops.push(...batch)
        const op = batch[0]!
        if (op.changes['name'] === 'bad') {
          return Promise.resolve({ results: [{ status: 'error' as const, message: 'refused' }] })
        }
        for (const [columnId, value] of Object.entries(op.changes))
          items.write(op.id, columnId, value)
        return Promise.resolve({ results: [{ status: 'ok' as const, id: op.id }] })
      },
    })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{ROW_H}}
          @editing={{editing}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.edit(0, 'name', 'good')
    await settled()
    assert.deepEqual(ops, [{ type: 'update', id: 'i0', changes: { name: 'good' } }])
    await grid.cell(0, 'name').text().should.equal('good')
    await grid.edit(1, 'name', 'bad')
    await settled()
    // The error result rolls back.
    await grid.cell(1, 'name').text().should.equal('Item 1')
    assert.strictEqual(editing.lastError, 'refused')
    await a11yAuditChecked()
  })
})
