// Editing in the template form (ADR 0028): the editing args of `<g.Column>` and its `<:editor>`
// block. The editor of the block renders in `.lt-overlay`, as the editor of `@editing` does.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { render } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridEditHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridRow } from '@ember-lattice/ember'
import { EditController } from '@ember-lattice/editing'

interface Item {
  id: string
  name: string
  size: string
}

const itemsGrid = () => GridEditHarness.named(ember(), 'Items')
/** The class names of the editor control of a column. */
const classesOf = async (grid: GridEditHarness, column: string) =>
  ((await grid.editor(column).attribute('class')) ?? '').split(/\s+/)

class Items {
  @tracked rows: Item[] = [
    { id: 'a', name: 'Item 0', size: 'S' },
    { id: 'b', name: 'Item 1', size: 'M' },
  ]

  save = (row: GridRow, columnId: string, value: unknown) => {
    this.rows = this.rows.map(item =>
      item === row.original ? { ...item, [columnId]: value } : item,
    )
  }
}

const valueOf = (event: Event) => (event.target as HTMLInputElement).value
const textOf = (value: unknown) => String(value ?? '')

module('Editing | template form', function (hooks) {
  setupRenderingTest(hooks)

  test('@editor on <g.Column> makes the column editable with that control', async function (assert) {
    const items = new Items()
    const editing = new EditController({ onCellEdit: items.save })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @label="Items"
          @rowHeight={{32}}
          @editing={{editing}}
          as |g|
        >
          <g.Column @id="name" @label="Name" @editor="input" />
          <g.Column @id="size" @label="Size" />
        </LatticeGrid>
      </template>,
    )
    const grid = itemsGrid()
    await grid.openEditor(0, 'size')
    // A column with no editor is not editable.
    await grid.isEditorOpen().should.be.false()

    await grid.openEditor(0, 'name')
    assert.true((await classesOf(grid, 'name')).includes('fw-control'), 'the Formwright control')
    assert.strictEqual(await grid.editor('name').inputValue(), 'Item 0')
    await grid.editor('name').fill('Renamed')
    await grid.pressInEditor('Enter')
    // The new @data shows.
    await grid.cell(0, 'name').text().should.equal('Renamed')
    await a11yAuditChecked()
  })

  test('an <:editor> block renders the editor of its column in the overlay', async function (assert) {
    const items = new Items()
    const editing = new EditController({ onCellEdit: items.save })
    await render(
      <template>
        <LatticeGrid
          @data={{items.rows}}
          @label="Items"
          @rowHeight={{32}}
          @editing={{editing}}
          as |g|
        >
          <g.Column @id="name" @label="Name" @editor="input" />
          <g.Column @id="size" @label="Size">
            <:editor as |e|>
              <input
                id={{e.id}}
                class="size-editor"
                aria-label={{e.label}}
                value={{textOf e.value}}
                {{on "input" (fnOf e.onChange)}}
              />
            </:editor>
          </g.Column>
        </LatticeGrid>
      </template>,
    )
    const grid = itemsGrid()
    await grid.openEditor(1, 'size')
    // The editor named Size is the input of the block, not the Formwright control.
    assert.deepEqual(
      await classesOf(grid, 'size'),
      ['size-editor'],
      'the block replaces the editor',
    )
    assert.strictEqual(await grid.editor('size').inputValue(), 'M')
    await grid.editor('size').fill('XL')
    await grid.pressInEditor('Enter')
    await grid.cell(1, 'size').text().should.equal('XL')

    await grid.openEditor(0, 'name')
    // Other columns keep their editor.
    assert.true((await classesOf(grid, 'name')).includes('fw-control'))
    await grid.editorText().should.equal('')
    assert.strictEqual(await grid.editor('size').count(), 0, 'the block editor is closed')
    await a11yAuditChecked()
  })
})

/** An input listener that gives the value to the editor. */
function fnOf(onChange: (value: unknown) => void) {
  return (event: Event) => onChange(valueOf(event))
}
