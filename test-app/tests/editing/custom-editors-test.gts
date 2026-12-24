// Editing: custom cell editors and cell renderers made of Joinery components (a combobox, a tag
// input with chips, a star rating, a calendar in a popup editor, a badge and a progress bar).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import { GridEditHarness, GridHarness } from '@ember-lattice/test-support'
import { ember } from '@harnessed-ts/ember'
import type { BoundingBox } from '@harnessed-ts/core'
import { EditableTasks, taskId } from 'test-app/editing/joinery-editors'
import TaskColumns from 'test-app/editing/task-columns'
import ItemColumns from 'test-app/editing/item-columns'
import { EditableItems, itemId, keepRanges, rangeFeatures } from 'test-app/editing/fixtures'
import { until } from 'test-app/tests/helpers/until'

const bottom = (box: BoundingBox) => box.y + box.height
/** The name of the day button (`dateStyle: full`). */
const DAY = /March 20, 2026/

module('Editing | custom editors', function (hooks) {
  setupRenderingTest(hooks)

  test('a combobox editor opens on a single click; Enter picks, then Enter saves', async function (assert) {
    const tasks = new EditableTasks()
    const trigger = { status: 'singleClick' } as const
    const editing = new EditController({ onCellEdit: tasks.onCellEdit })
    const grid = GridHarness.named(ember(), 'Tasks')
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(
      <template>
        <LatticeGrid
          @data={{tasks.rows}}
          @getRowId={{taskId}}
          @features={{rangeFeatures}}
          @label="Tasks"
          @rowHeight={{40}}
          @editing={{editing}}
          as |g|
        >
          <TaskColumns @g={{g}} @trigger={{trigger}} />
        </LatticeGrid>
      </template>,
    )
    // The renderer shows the value.
    await grid.cell(0, 'status').text().should.equal('To do')
    await grid.cell(0, 'status').click()
    await editor.isEditorOpen().should.be.true()
    // The focus is in the real input, named Status, with the editor ID.
    await editor.isEditorFocused('status').should.be.true()
    assert.true((await editor.editor('status').attribute('id'))!.endsWith('-editor'))
    await editor.typeInEditor('Don')
    await editor.pressInEditor('Enter')
    // The first Enter picks the item.
    await editor.isEditorOpen().should.be.true()
    assert.strictEqual(tasks.rows[0]!.status, 'To do')
    await editor.pressInEditor('Enter')
    // The second Enter saves.
    await editor.isEditorOpen().should.be.false()
    assert.strictEqual(tasks.rows[0]!.status, 'Done')
    await grid.cell(0, 'status').text().should.equal('Done')
    // The focus moves down.
    await grid.cell(1, 'status').isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('Escape closes the open list first, then cancels the edit', async function (assert) {
    const tasks = new EditableTasks()
    const editing = new EditController({ onCellEdit: tasks.onCellEdit })
    const grid = GridHarness.named(ember(), 'Tasks')
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(
      <template>
        <LatticeGrid
          @data={{tasks.rows}}
          @getRowId={{taskId}}
          @features={{rangeFeatures}}
          @label="Tasks"
          @rowHeight={{40}}
          @editing={{editing}}
          as |g|
        >
          <TaskColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.cell(1, 'status').doubleClick()
    await editor.typeInEditor('D')
    await editor.isEditorListOpen().should.be.true()
    await editor.pressInEditor('Escape')
    await editor.isEditorListOpen().should.be.false()
    // The edit stays open.
    await editor.isEditorOpen().should.be.true()
    await editor.pressInEditor('Escape')
    // The second Escape cancels.
    await editor.isEditorOpen().should.be.false()
    assert.strictEqual(tasks.rows[1]!.status, 'Doing')
    // The focus goes back to the cell.
    await grid.cell(1, 'status').isFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('a tag input with chips in a popup editor: Backspace removes a chip, Enter saves', async function (assert) {
    const tasks = new EditableTasks()
    const editing = new EditController({ onCellEdit: tasks.onCellEdit })
    const grid = GridHarness.named(ember(), 'Tasks')
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(
      <template>
        <LatticeGrid
          @data={{tasks.rows}}
          @getRowId={{taskId}}
          @features={{rangeFeatures}}
          @label="Tasks"
          @rowHeight={{40}}
          @editing={{editing}}
          as |g|
        >
          <TaskColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid
      .cell(2, 'tags')
      .text()
      .should.match(/^ops\s+design$/)
    await grid.cell(2, 'tags').doubleClick()
    await editor.editorMode().should.equal('popup')
    await editor.isEditorFocused('tags').should.be.true()
    // The chips show the tags.
    await editor.editorText().should.include('design')
    await editor.pressInEditor('Backspace')
    await editor.pressInEditor('Enter')
    await editor.isEditorOpen().should.be.false()
    assert.deepEqual(tasks.rows[2]!.tags, ['ops'])
    await grid.cell(2, 'tags').text().should.equal('ops')
    await a11yAuditChecked()
  })

  test('a star rating: the focus goes to the checked star; Enter saves the new rating', async function (assert) {
    const tasks = new EditableTasks()
    const editing = new EditController({ onCellEdit: tasks.onCellEdit })
    const grid = GridHarness.named(ember(), 'Tasks')
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(
      <template>
        <LatticeGrid
          @data={{tasks.rows}}
          @getRowId={{taskId}}
          @features={{rangeFeatures}}
          @label="Tasks"
          @rowHeight={{40}}
          @editing={{editing}}
          as |g|
        >
          <TaskColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.cell(1, 'rating').doubleClick()
    // The focus is in the editor.
    await editor.isEditorFocused().should.be.true()
    // The checked star has the focus.
    await editor.focusedEditorControl().should.deep.include({ checked: true })
    await editor.clickInEditor(/^2 /)
    await editor.pressInEditor('Enter')
    await editor.isEditorOpen().should.be.false()
    assert.strictEqual(tasks.rows[1]!.rating, 2)
    await a11yAuditChecked()
  })

  test('a calendar in a popup editor: it is wider than the cell, and Enter on a day saves it', async function (assert) {
    const tasks = new EditableTasks()
    const editing = new EditController({ onCellEdit: tasks.onCellEdit })
    const grid = GridHarness.named(ember(), 'Tasks')
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(
      <template>
        <LatticeGrid
          @data={{tasks.rows}}
          @getRowId={{taskId}}
          @features={{rangeFeatures}}
          @label="Tasks"
          @rowHeight={{40}}
          @editing={{editing}}
          as |g|
        >
          <TaskColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    await grid.cell(0, 'due').doubleClick()
    await editor.editorMode().should.equal('popup')
    const box = await editor.editorBounds()
    const at = await grid.cell(0, 'due').self.boundingBox()
    assert.true(box.width > at.width, 'the popup is wider than the cell')
    assert.true(Math.abs(box.y - bottom(at)) < 1, 'it opens under the cell')
    // The focus is in the calendar.
    await editor.isEditorFocused().should.be.true()
    await editor.clickInEditor(DAY)
    await editor.pressInEditor('Enter')
    await editor.isEditorOpen().should.be.false()
    assert.strictEqual(tasks.rows[0]!.due, '2026-03-20')
    await a11yAuditChecked()
  })

  test('a renderer shows the optimistic value while the save waits', async function (assert) {
    const tasks = new EditableTasks()
    let release = () => {}
    tasks.holdSaves(new Promise<void>(resolve => (release = resolve)))
    const editing = new EditController({ onCellEdit: tasks.onCellEdit })
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(
      <template>
        <LatticeGrid
          @data={{tasks.rows}}
          @getRowId={{taskId}}
          @features={{rangeFeatures}}
          @label="Tasks"
          @rowHeight={{40}}
          @editing={{editing}}
          as |g|
        >
          <TaskColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const done = GridHarness.named(ember(), 'Tasks').cell(0, 'done')
    await done.valueNow().should.equal(0)
    await editor.openEditor(0, 'done')
    await editor.editor('done').fill('75')
    const saved = editor.pressInEditor('Enter')
    await until(async () => (await done.valueNow()) === 75)
    // The renderer shows the new value.
    await done.valueNow().should.equal(75)
    assert.strictEqual(tasks.rows[0]!.done, 0, 'the save waits')
    release()
    await saved
    assert.strictEqual(tasks.rows[0]!.done, 75)
    await a11yAuditChecked()
  })

  test('a popup editor that does not fit under the cell opens over the cell top', async function (assert) {
    const items = new EditableItems(20)
    const popup = ['name']
    const editing = new EditController({ onCellEdit: items.onCellEdit })
    await render(
      <template>
        <div style="block-size: 150px">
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
        </div>
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Items')
    const view = await grid.viewBounds()
    // The last row that is all in the view: the editor (one row high) does not fit under it.
    let last = 0
    while (bottom(await grid.cell(last + 1, 'name').self.boundingBox()) <= bottom(view)) last += 1
    await grid.openEditor(last, 'name')
    const editor = await grid.editorBounds()
    const at = await grid.cell(last, 'name').self.boundingBox()
    assert.true(bottom(editor) <= bottom(view) + 1, 'the editor is inside the view')
    assert.true(Math.abs(bottom(editor) - at.y) < 1, 'it ends at the top of the cell')
    await a11yAuditChecked()
  })

  test('a click on the content of a renderer (the stars of a rating) opens the editor', async function () {
    const tasks = new EditableTasks()
    const trigger = { rating: 'singleClick' } as const
    const editing = new EditController({ onCellEdit: tasks.onCellEdit })
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(
      <template>
        <LatticeGrid
          @data={{tasks.rows}}
          @getRowId={{taskId}}
          @features={{rangeFeatures}}
          @label="Tasks"
          @rowHeight={{40}}
          @editing={{editing}}
          as |g|
        >
          <TaskColumns @g={{g}} @trigger={{trigger}} />
        </LatticeGrid>
      </template>,
    )
    await GridHarness.named(ember(), 'Tasks').cell(0, 'rating').clickContent()
    // The editor opens.
    await editor.isEditorOpen().should.be.true()
    await editor.isEditorFocused().should.be.true()
    await a11yAuditChecked()
  })

  test('a popup editor that fits neither under nor over the cell moves into the view', async function (assert) {
    const tasks = new EditableTasks()
    const editing = new EditController({ onCellEdit: tasks.onCellEdit })
    await render(
      <template>
        <div style="block-size: 260px">
          <LatticeGrid
            @data={{tasks.rows}}
            @getRowId={{taskId}}
            @features={{rangeFeatures}}
            @label="Tasks"
            @rowHeight={{40}}
            @editing={{editing}}
            as |g|
          >
            <TaskColumns @g={{g}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Tasks')
    await grid.openEditor(2, 'due')
    const editor = await grid.editorBounds()
    const view = await grid.viewBounds()
    const at = await grid.cell(2, 'due').self.boundingBox()
    assert.true(bottom(at) + editor.height > bottom(view), 'it does not fit under the cell')
    assert.true(at.y - editor.height < view.y, 'it does not fit over the cell')
    assert.true(bottom(editor) <= bottom(view) + 1, 'its bottom is in the view')
    await a11yAuditChecked()
  })
})
