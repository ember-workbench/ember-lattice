// RichSelectHarness drives the rich select combobox of @ember-lattice/editing: its list, its
// options, the active option, the keys, the typed text and a click on an option.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { ember } from '@harnessed-ts/ember'
import { RichSelect } from '@ember-lattice/editing'
import { RichSelectHarness } from '@ember-lattice/test-support'
import { a11yAuditChecked } from '../helpers/a11y-audit-checked.ts'

const OPTIONS = ['Red', 'Green', 'Blue']

class Holder {
  @tracked value: unknown = null
}

module('Test support | RichSelectHarness', function (hooks) {
  setupRenderingTest(hooks)

  test('it reads the list and the options, and presses, types and picks', async function (assert) {
    const h = new Holder()
    const onChange = (v: unknown) => (h.value = v)
    await render(
      <template>
        <RichSelect
          @id="color"
          @name="color"
          @type="custom"
          @value={{h.value}}
          @onChange={{onChange}}
          @options={{OPTIONS}}
          aria-label="Color"
        />
      </template>,
    )
    const select = RichSelectHarness.named(ember(), 'Color')
    await select.isExpanded().should.be.true()
    await select.autocomplete().should.equal('list')
    await select.listRole().should.equal('listbox')
    await select.optionTexts().should.eql(['Red', 'Green', 'Blue'])
    await select.options().should.have.length(3)
    const [first] = await select.options()
    assert.deepEqual(
      { setSize: first?.setSize, posInSet: first?.posInSet },
      { setSize: 3, posInSet: 1 },
    )
    await select.activeOption().should.be.null()
    await select.press('ArrowDown')
    await select.activeOption().should.eql({ text: 'Red', selected: true })
    assert.strictEqual(h.value, 'Red')
    await select.type('blu')
    await select.optionTexts().should.eql(['Blue'])
    await select.pickOption('Blue')
    assert.strictEqual(h.value, 'Blue')
    await a11yAuditChecked()
  })
})
