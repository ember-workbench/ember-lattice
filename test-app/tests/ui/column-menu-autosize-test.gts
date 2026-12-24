// The auto-size items of the column menu (AG Grid "Autosize this column" and "Autosize all
// columns"): they size the columns to their rendered content through the grid API of the header
// slot (`@grid.autoSizeColumns`).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import type { TOC } from '@ember/component/template-only'
import { ember } from '@harnessed-ts/ember'
import {
  columnResizingFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  emberReactivityBindings,
  tableFeatures,
} from '@ember-lattice/core'
import { LatticeGrid } from '@ember-lattice/ember'
import type { GridColumns } from '@ember-lattice/ember'
import { GridColumnMenu } from '@ember-lattice/ui'
import { ColumnMenuHarness, GridHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'
import { setupPageSurface } from './page-surface.ts'
import { until } from 'test-app/tests/helpers/until'

const features = tableFeatures({
  coreReactivityFeature: emberReactivityBindings(),
  columnSizingFeature,
  // The grid draws a separator, and auto-sizes a column, only with the resizing feature.
  columnResizingFeature,
  columnVisibilityFeature,
})

interface Item {
  name: string
  note: string
}

const noteRows: Item[] = Array.from({ length: 5 }, (_, i) => ({
  name: `N${i}`,
  note: `A long note that needs a wide column, number ${i}`,
}))

/** Name (300 px) and Note (60 px), each with the column menu after its header text. */
const NoteColumns: TOC<{ Args: { g: GridColumns<Item>; resizable: boolean } }> = <template>
  <@g.Column
    @id="name"
    @label="Name"
    @size={{300}}
    @resizable={{@resizable}}
    @headerEnd={{GridColumnMenu}}
  />
  <@g.Column
    @id="note"
    @label="Note"
    @size={{60}}
    @resizable={{@resizable}}
    @headerEnd={{GridColumnMenu}}
  />
</template>

module('UI | column menu auto-size', function (hooks) {
  setupRenderingTest(hooks)
  setupPageSurface(hooks)

  test('"Autosize this column" sizes the column; "Autosize all columns" sizes each column', async function (assert) {
    await render(
      <template>
        <div style="inline-size: 900px; block-size: 240px">
          <LatticeGrid
            @data={{noteRows}}
            @features={{features}}
            @label="Notes"
            @rowHeight={{32}}
            as |g|
          >
            <NoteColumns @g={{g}} @resizable={{true}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Notes')
    // The header name is its label: the menu button has its own name.
    const name = () => grid.header('Name').width()
    const note = () => grid.header('Note').width()

    const items = await (await ColumnMenuHarness.named(ember(), 'Note', grid).open()).items()
    assert.true(items.includes('Autosize this column'), items.join(', '))
    assert.true(items.includes('Autosize all columns'), items.join(', '))
    await ColumnMenuHarness.named(ember(), 'Note', grid).menu().choose('Autosize this column')
    await until(async () => (await note()) > 200)
    assert.true((await note()) > 200, 'the Note column grows to its long text')
    assert.strictEqual(await name(), 300, 'the other column keeps its size')

    await ColumnMenuHarness.named(ember(), 'Note', grid).choose('Autosize all columns')
    await until(async () => (await name()) < 300)
    assert.true((await name()) < 120, `the Name column shrinks to its short text (${await name()})`)
    assert.true((await note()) > 200, 'the Note column keeps its content size')
    await a11yAuditChecked()
  })

  test('a column that cannot resize has no auto-size items', async function (assert) {
    await render(
      <template>
        <div style="inline-size: 900px; block-size: 240px">
          <LatticeGrid
            @data={{noteRows}}
            @features={{features}}
            @label="Notes"
            @rowHeight={{32}}
            as |g|
          >
            <NoteColumns @g={{g}} @resizable={{false}} />
          </LatticeGrid>
        </div>
      </template>,
    )
    const grid = GridHarness.named(ember(), 'Notes')
    const items = await (await ColumnMenuHarness.named(ember(), 'Note', grid).open()).items()
    assert.false(items.includes('Autosize this column'), items.join(', '))
    assert.false(items.includes('Autosize all columns'), items.join(', '))
    await a11yAuditChecked()
  })
})
