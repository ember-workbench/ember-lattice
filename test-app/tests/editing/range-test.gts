// Editing: range selection on the engine cell selection, and the status bar data (plan section 7).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'
import { GridEditHarness } from '@ember-lattice/test-support'
import { createQuery, role } from '@harnessed-ts/core'
import { ember } from '@harnessed-ts/ember'
import ItemColumns from 'test-app/editing/item-columns'
import { EditableItems, itemId, keepRanges, rangeFeatures } from 'test-app/editing/fixtures'
import { itemTable, rangeSummaryOf } from 'test-app/grid/table-of'

const ROW_H = 32
const grid = () => GridEditHarness.named(ember(), 'Items')

module('Editing | range selection', function (hooks) {
  setupRenderingTest(hooks)

  test('Shift+arrows extend a range from the active cell; aria-selected marks its cells', async function (assert) {
    const items = new EditableItems()
    await render(
      <template>
        <style>
          .lt-cell[aria-selected="true"] {
            background: var(--lt-range-bg);
            box-shadow: inset 0 0 0 0 1px var(--lt-range-border);
          }
        </style>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const g = grid()
    assert.strictEqual(await g.self.attribute('aria-multiselectable'), 'true')
    await g.cell(1, 'name').focus()
    await g.press('ArrowRight')
    assert.deepEqual(await g.rangeCells(), ['1:qty'], 'a move makes the new cell the range')
    await g.extend('ArrowDown')
    await g.extend('ArrowRight')
    assert.deepEqual(await g.rangeCells(), ['1:qty', '1:due', '2:qty', '2:due'])
    assert.true(await g.isFocused(1, 'qty'), 'the active cell stays')
    assert.strictEqual(await g.cell(0, 'qty').self.attribute('aria-selected'), 'false')
    const bg = (await g.cellStyle(2, 'due')).backgroundColor
    assert.notStrictEqual(bg, (await g.cellStyle(3, 'due')).backgroundColor, '--lt-range-bg')
    await a11yAuditChecked()
  })

  test('a range drag selects the cells and no page text', async function (assert) {
    const items = new EditableItems(5)
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const g = grid()
    await g.dragRange(1, 'name', 3, 'due')
    assert.deepEqual(await g.rangeCells(), [
      '1:name',
      '1:qty',
      '1:due',
      '2:name',
      '2:qty',
      '2:due',
      '3:name',
      '3:qty',
      '3:due',
    ])
    assert.strictEqual(await g.pageSelectionText(), '', 'the cells show no page text selection')
    await a11yAuditChecked()
  })

  test('after a range drag, the text of the open cell editor can be selected', async function (assert) {
    const items = new EditableItems(5)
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
    const g = grid()
    await g.dragRange(1, 'name', 2, 'qty')
    await g.openEditor(1, 'name')
    assert.true(await g.isEditorFocused('name'))
    assert.notStrictEqual((await g.editorControlStyle()).userSelect, 'none')
    await g.press('Escape')
    await a11yAuditChecked()
  })

  test('Shift+click extends, Ctrl+click adds a range, and Ctrl+A selects all cells', async function (assert) {
    const items = new EditableItems(3)
    const host = LatticeGrid.stateHost()
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @stateHost={{host}}
          @label="Items"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const g = grid()
    await g.mouseDown(0, 'name')
    await g.mouseDown(1, 'qty', { shiftKey: true })
    assert.deepEqual(await g.rangeCells(), ['0:name', '0:qty', '1:name', '1:qty'])
    await g.mouseDown(2, 'done', { ctrlKey: true })
    assert.deepEqual(await g.rangeCells(), ['0:name', '0:qty', '1:name', '1:qty', '2:done'])
    await g.cell(0, 'name').focus()
    await g.press('A', { ctrlKey: true })
    assert.strictEqual(
      itemTable(host).getSelectedCellCount(),
      3 * 6,
      'all cells, also the ones not rendered',
    )
    await a11yAuditChecked()
  })

  test('the harness reads a range; rangeSummary gives the count, sum and average', async function (assert) {
    const items = new EditableItems()
    const g = grid()
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{ROW_H}}
        >
          <:columns as |columns|>
            <ItemColumns @g={{columns}} />
          </:columns>
          <:statusBar as |api|>
            {{#let (rangeSummaryOf api.table) as |sum|}}
              <output aria-label="Range summary">{{sum.count}}
                cells, sum
                {{sum.sum}}, average
                {{sum.average}}</output>
            {{/let}}
          </:statusBar>
        </LatticeGrid>
      </template>,
    )
    await g.cell(0, 'qty').focus()
    await g.extend('ArrowDown')
    await g.extend('ArrowDown')
    const summary = createQuery(ember(), [], role('status', { name: 'Range summary' }))
    await summary.should.readAs(/^3\s+cells, sum\s+60, average\s+20$/)
    assert.true(await g.cell(2, 'qty').isInRange())
    assert.false(await g.cell(3, 'qty').isInRange())
    await g.extend('ArrowLeft')
    // Text cells count, not sum.
    await summary.should.readAs(/^6\s+cells, sum\s+60, average\s+20$/)
    await a11yAuditChecked()
  })

  test('data-range-edge lists the logical edges of the range that a cell sits on', async function (assert) {
    const items = new EditableItems()
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @getRowId={{itemId}}
          @features={{rangeFeatures}}
          @tableOptions={{keepRanges}}
          @label="Items"
          @rowHeight={{ROW_H}}
          as |g|
        >
          <ItemColumns @g={{g}} />
        </LatticeGrid>
      </template>,
    )
    const g = grid()
    const edge = (row: number, column: string) =>
      g.cell(row, column).self.attribute('data-range-edge')
    await g.cell(1, 'qty').focus()
    await g.extend('ArrowDown')
    await g.extend('ArrowDown')
    await g.extend('ArrowRight')
    assert.strictEqual(await edge(1, 'qty'), 'block-start inline-start')
    assert.strictEqual(await edge(1, 'due'), 'block-start inline-end')
    assert.strictEqual(await edge(2, 'qty'), 'inline-start')
    assert.strictEqual(await edge(3, 'due'), 'block-end inline-end')
    assert.strictEqual(await edge(0, 'qty'), null)
    await g.press('ArrowLeft')
    assert.strictEqual(
      await edge(1, 'name'),
      'block-start block-end inline-start inline-end',
      'one cell',
    )
    await a11yAuditChecked()
  })
})
