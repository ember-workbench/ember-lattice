// The checked audit fails when axe can check no contrast, also with no violations.
import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { render, getRootElement } from '@ember/test-helpers'
import { LatticeGrid } from '@ember-lattice/ember'
import DemoColumns from 'test-app/grid/demo-columns'
import { demoRowId, demoRows } from 'test-app/grid/fixtures'
import { a11yAuditChecked } from './a11y-audit-checked.ts'

module('Helpers | a11yAuditChecked', function (hooks) {
  setupRenderingTest(hooks)

  test('passes on a grid with the theme, and fails when an element covers the cells', async function (assert) {
    const rows = demoRows(5)
    await render(
      <template>
        <LatticeGrid
          @data={{rows}}
          @getRowId={{demoRowId}}
          @label="Orders"
          @rowHeight={{32}}
          as |g|
        >
          <DemoColumns @g={{g}} @count={{3}} />
        </LatticeGrid>
      </template>,
    )
    await a11yAuditChecked()
    assert.ok(true, 'the grid passes')

    const cover = document.createElement('div')
    cover.setAttribute('style', 'position: fixed; inset: 0; background: white; z-index: 10')
    getRootElement().append(cover)
    await assert.rejects(a11yAuditChecked(), /checked no node for color-contrast/)
  })
})
