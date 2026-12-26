// Rich select: the combobox editor with a filtered, virtualized list (APG combobox pattern).
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { find, render, settled, waitFor, waitUntil } from '@ember/test-helpers'
import { ember } from '@harnessed-ts/ember'
import { GridEditHarness, RichSelectHarness } from '@ember-lattice/test-support'
import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { constructTable } from '@ember-lattice/core'
import type { ColumnDef } from '@ember-lattice/core'
import { LatticeGrid } from '@ember-lattice/ember'
import { EditController, RichSelect } from '@ember-lattice/editing'
import { editFeatures } from 'test-app/editing/fixtures'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const MANY = Array.from({ length: 1000 }, (_, i) => `Option ${i}`)
const pick = () => RichSelectHarness.named(ember(), 'Pick')

class Holder {
  @tracked value: unknown = null
}

const text = (option: unknown) => String(option)

const Bold: TOC<{ Args: { option: unknown; active: boolean } }> = <template>
  <b class="custom-item" data-active={{if @active "yes"}}>{{text @option}}</b>
</template>

module('Editing | rich select', function (hooks) {
  setupRenderingTest(hooks)

  test('a virtualized listbox: the keys move the value; a typed text filters the list', async function (assert) {
    const h = new Holder()
    const onChange = (v: unknown) => (h.value = v)
    await render(
      <template>
        <RichSelect
          @id="pick"
          @name="pick"
          @type="custom"
          @value={{h.value}}
          @onChange={{onChange}}
          @options={{MANY}}
          aria-label="Pick"
        />
      </template>,
    )
    const select = pick()
    await select.isExpanded().should.be.true()
    await select.autocomplete().should.equal('list')
    await select.listRole().should.equal('listbox')
    const options = await select.options()
    assert.ok(options.length < 40, 'only a window of the options renders')
    assert.deepEqual([options[0]?.setSize, options[0]?.posInSet], [1000, 1])
    await select.self.focus()
    await select.press('ArrowDown')
    assert.strictEqual(h.value, 'Option 0')
    await select.press('ArrowDown')
    assert.strictEqual(h.value, 'Option 1')
    await select.activeOption().should.eql({ text: 'Option 1', selected: true })
    await select.press('End')
    assert.strictEqual(h.value, 'Option 999')
    // The last option scrolls into the window.
    await select.activeOption().should.deep.include({ text: 'Option 999' })
    await select.type('option 99')
    assert.strictEqual(h.value, 'Option 99', 'the first match is the value (typeahead)')
    // The list shows the matches.
    assert.strictEqual((await select.options())[0]?.setSize, 11)
    await select.pickOption((await select.optionTexts())[2]!)
    assert.strictEqual(h.value, 'Option 991')
    await a11yAuditChecked()
  })

  test('a search that ends after the editor closed changes no value', async function (assert) {
    const h = new Holder()
    const onChange = (v: unknown) => (h.value = v)
    let release = () => {}
    const search = (query: string) =>
      new Promise<string[]>(resolve => (release = () => resolve(query ? ['Found'] : [])))
    class Open {
      @tracked open = true
    }
    const view = new Open()
    // `render` waits for the first search.
    const rendered = render(
      <template>
        {{#if view.open}}
          <RichSelect
            @id="pick"
            @name="pick"
            @type="custom"
            @value={{h.value}}
            @onChange={{onChange}}
            @search={{search}}
            aria-label="Pick"
          />
        {{/if}}
      </template>,
    )
    await waitFor('#pick')
    release()
    await rendered
    const input = find('#pick') as HTMLInputElement
    input.value = 'f'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    view.open = false
    await waitUntil(() => find('#pick') === null)
    release()
    await settled()
    assert.strictEqual(h.value, null)
  })

  test('async values from @search, and a custom item component', async function (assert) {
    const h = new Holder()
    const onChange = (v: unknown) => (h.value = v)
    const searches: string[] = []
    const search = (text: string) => {
      searches.push(text)
      return Promise.resolve(MANY.filter(o => o.endsWith(text)).slice(0, 5))
    }
    await render(
      <template>
        <RichSelect
          @id="pick"
          @name="pick"
          @type="custom"
          @value={{h.value}}
          @onChange={{onChange}}
          @search={{search}}
          @item={{Bold}}
          aria-label="Pick"
        />
      </template>,
    )
    const select = pick()
    await select.type('7')
    assert.deepEqual(searches, ['', '7'])
    await select
      .optionTexts()
      .should.eql(['Option 7', 'Option 17', 'Option 27', 'Option 37', 'Option 47'])
    // Each option renders the custom item: a `b` element.
    assert.true((await select.options()).every(option => option.tags.includes('b')))
    await select.press('ArrowDown')
    // The item gets @active.
    assert.strictEqual(find('[data-active="yes"]')?.textContent?.trim(), 'Option 17')
    assert.strictEqual(h.value, 'Option 17')
    await a11yAuditChecked()
  })

  test('in the grid: Enter opens it, ArrowDown picks, Enter commits', async function () {
    let data = [{ id: 'a', status: 'open' }]
    const columns: Array<ColumnDef<typeof editFeatures, { id: string; status: string }>> = [
      {
        id: 'status',
        header: 'Status',
        accessorKey: 'status',
        meta: { lattice: { editor: RichSelect, options: ['open', 'held', 'closed'] } },
      },
    ]
    const table = constructTable({
      features: editFeatures,
      columns,
      data,
      getRowId: row => row.id,
    })
    const editing = new EditController({
      onCellEdit: (row, columnId, value) => {
        data = data.map(d => (d.id === row.id ? { ...d, [columnId]: value } : d))
        table.setOptions(old => ({ ...old, data }))
        return Promise.resolve()
      },
    })
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Items" @rowHeight={{32}} @editing={{editing}} />
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Items')
    await grid.openEditor(0, 'status')
    // The editor is the combobox named Status.
    await grid.isEditorFocused('status').should.be.true()
    const select = RichSelectHarness.named(ember(), 'Status')
    // The current value is active.
    await select.activeOption().should.deep.include({ text: 'open' })
    await select.press('ArrowDown')
    await a11yAuditChecked()
    // Enter commits and closes the editor: press it through the grid.
    await grid.pressInEditor('Enter')
    await grid.cell(0, 'status').text().should.equal('held')
  })
  test('in the grid: the CellEditor gives meta.lattice.search and optionComponent to RichSelect', async function (assert) {
    const searches: string[] = []
    const search = (text: string) => {
      searches.push(text)
      return Promise.resolve(MANY.filter(o => o.endsWith(text)).slice(0, 3))
    }
    const columns: Array<ColumnDef<typeof editFeatures, { id: string; pick: string }>> = [
      {
        id: 'pick',
        header: 'Pick',
        accessorKey: 'pick',
        meta: { lattice: { editor: RichSelect, search, optionComponent: Bold } },
      },
    ]
    const table = constructTable({
      features: editFeatures,
      columns,
      data: [{ id: 'a', pick: 'Option 1' }],
      getRowId: row => row.id,
    })
    const editing = new EditController({ onCellEdit: () => Promise.resolve() })
    await render(
      <template>
        <LatticeGrid @table={{table}} @label="Items" @rowHeight={{32}} @editing={{editing}} />
      </template>,
    )
    const grid = GridEditHarness.named(ember(), 'Items')
    await grid.openEditor(0, 'pick')
    await grid.isEditorFocused('pick').should.be.true()
    const select = pick()
    await select.type('9')
    assert.deepEqual(searches, ['', '9'], 'the grid editor calls meta.lattice.search')
    // Each option renders with meta.lattice.optionComponent.
    await select.optionTexts().should.eql(['Option 9', 'Option 19', 'Option 29'])
    assert.true((await select.options()).every(option => option.tags.includes('b')))
    await a11yAuditChecked()
  })
})
