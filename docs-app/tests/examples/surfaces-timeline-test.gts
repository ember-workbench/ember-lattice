import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { render } from '@ember/test-helpers'
import { a11yAuditChecked } from 'docs-app/tests/helpers/a11y-audit-checked'
import { ember } from '@harnessed-ts/ember'
import { TimelineHarness } from '@ember-lattice/test-support'
import SurfacesTimeline from 'docs-app/examples/surfaces-timeline'

module('Example | surfaces-timeline', function (hooks) {
  setupRenderingTest(hooks)

  test('a plan as bars on an axis of points; Enter selects a bar', async function (assert) {
    await render(<template><SurfacesTimeline /></template>)
    // `named` finds the timeline by its role (grid) and its accessible name.
    const timeline = TimelineHarness.named(ember(), 'Release plan')
    await assert.harness(timeline).isPresent()
    assert.strictEqual(await timeline.barCount(), 8)
    // The bars of one group are together, under the group row.
    assert.deepEqual(await timeline.groups(), ['Server', 'App', 'Docs'])
    assert.deepEqual(await timeline.barSpan('app-2'), { start: 5, end: 10 })
    // The name of a bar is its label (the ID here), then its description.
    assert.strictEqual(await timeline.barText('app-2'), 'app-2: Sync screen, 5 to 10 points')
    assert.deepEqual(await timeline.range('app-2'), { from: 4, to: 14 })
    assert.true(await timeline.isCritical('app-2'))
    // A link for each blocker: from the end of the blocker to the start of the bar.
    assert.deepEqual(
      (await timeline.links()).filter(link => link.to === 'app-2'),
      [
        { from: 'api-1', to: 'app-2' },
        { from: 'app-1', to: 'app-2' },
      ],
    )
    assert.strictEqual((await timeline.band())?.from, 13)

    // One tab stop. The arrow keys move between the bars, and Enter selects a bar.
    await timeline.bar('api-1').focus()
    await timeline.press('ArrowDown')
    await timeline.press('Enter')
    assert.strictEqual(await timeline.selectedBarId(), 'api-2')
    await assert.harness(timeline).isPresent()
    await a11yAuditChecked()
  })
})
