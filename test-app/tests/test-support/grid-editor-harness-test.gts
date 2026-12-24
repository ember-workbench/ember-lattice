// The editor reads and actions of GridEditHarness drive a static fixture that follows docs/prd/2026-12-01-m2-grid-contract/index.html section 8:
// `div.lt-editor` in the `.lt-overlay` of `.lt-grid-root`, beside the grid. The Grid component
// is not used here: these tests pin the harness, not the Grid.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { focus, render } from '@ember/test-helpers'
import { on } from '@ember/modifier'
import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { ember } from '@harnessed-ts/ember'
import { GridEditHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

class Log {
  @tracked text = ''
  @tracked keys: string[] = []
  @tracked clicked = ''
  onInput = (event: Event) => {
    this.text = (event.target as HTMLInputElement).value
  }
  onKey = (event: KeyboardEvent) => {
    this.keys = [...this.keys, event.shiftKey ? `Shift+${event.key}` : event.key]
  }
  pick = (day: string) => () => {
    this.clicked = day
  }
}

const Fixture: TOC<{ Args: { log: Log; open: boolean } }> = <template>
  <div class="lt-grid-root">
    <div class="lt-grid" role="grid" aria-label="Tasks" aria-rowcount="1" aria-colcount="1">
      <div role="row" aria-rowindex="1">
        <div role="gridcell" aria-colindex="1">Plan</div>
      </div>
    </div>
    <div class="lt-overlay">
      {{#if @open}}
        <div class="lt-editor" data-lt-edit-mode="popup" data-lt-edit-state="editing">
          <input
            id="editor"
            aria-label="Title"
            {{on "input" @log.onInput}}
            {{on "keydown" @log.onKey}}
          />
          <button type="button" aria-label="December 24" {{on "click" (@log.pick "24")}}>24</button>
          <button type="button" aria-label="December 25" {{on "click" (@log.pick "25")}}>25</button>
          <select aria-label="Status">
            <option></option>
            <option>open</option>
            <option> held </option>
          </select>
          <div class="lt-editor-error" role="alert">A title is required</div>
        </div>
      {{/if}}
    </div>
  </div>
</template>

module('test-support | GridEditHarness editor', function (hooks) {
  setupRenderingTest(hooks)

  test('it reads the editor: open, mode, state, errors and focus', async function (assert) {
    const events = new Log()
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(<template><Fixture @log={{events}} @open={{true}} /></template>)
    assert.true(await editor.isEditorOpen())
    assert.strictEqual(await editor.editorMode(), 'popup')
    assert.strictEqual(await editor.editorState(), 'editing')
    assert.deepEqual(await editor.editorErrors(), ['A title is required'])
    assert.false(await editor.isEditorFocused())
    await focus('#editor')
    assert.true(await editor.isEditorFocused())
    await a11yAuditChecked()
  })

  test('it types, presses keys and clicks a control by its name', async function (assert) {
    const events = new Log()
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(<template><Fixture @log={{events}} @open={{true}} /></template>)
    await focus('#editor')
    await editor.typeInEditor('Ship')
    assert.strictEqual(events.text, 'Ship')
    await editor.pressInEditor('Enter')
    await editor.pressInEditor('Tab', { shiftKey: true })
    assert.deepEqual(events.keys, ['Enter', 'Shift+Tab'])
    await editor.clickInEditor(/24/)
    assert.strictEqual(events.clicked, '24')
    try {
      await editor.clickInEditor(/December/)
      assert.ok(false, 'two matches throw')
    } catch (error) {
      assert.true(String(error).includes('found 2'), 'two matches throw')
    }
    await a11yAuditChecked()
  })

  test('it reads the option texts of the editor, and the editor is not in the grid', async function () {
    const events = new Log()
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(<template><Fixture @log={{events}} @open={{true}} /></template>)
    await editor.editorOptions().should.eql(['', 'open', 'held'])
    await editor.isEditorInGrid().should.be.false()
    await a11yAuditChecked()
  })

  test('with no editor it is closed, and a key press throws', async function (assert) {
    const events = new Log()
    const editor = GridEditHarness.named(ember(), 'Tasks')
    await render(<template><Fixture @log={{events}} @open={{false}} /></template>)
    assert.false(await editor.isEditorOpen())
    assert.strictEqual(await editor.editorMode(), null)
    assert.deepEqual(await editor.editorErrors(), [])
    try {
      await editor.pressInEditor('Enter')
      assert.ok(false, 'it throws')
    } catch (error) {
      assert.true(String(error).includes('not in the cell editor'), 'it throws')
    }
    await a11yAuditChecked()
  })
})
