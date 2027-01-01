import { module, test } from 'qunit'
import { setupRenderingTest } from 'ember-qunit'
import { tracked } from '@glimmer/tracking'
import { isDevelopingApp } from '@embroider/macros'
import { renderError } from '../helpers/render-error.gts'

// The tests must run on a development build. Only there do Ember's assertions run, for
// example the error for a state write during render. Without them, the "no write during
// render" tests in the Grid, List and State suites cannot fail.
module('Unit | the test build has Ember debug assertions', function (hooks) {
  setupRenderingTest(hooks)

  test('the app build is a development build', function (assert) {
    assert.true(isDevelopingApp())
  })

  test('a write during render raises the backtracking assertion', async function (assert) {
    class Box {
      @tracked n = 0
    }
    const box = new Box()
    const readThenWrite = () => {
      const value = box.n
      box.n = value + 1
      return value
    }
    const [message = ''] = await renderError(<template>{{box.n}}{{(readThenWrite)}}</template>)
    assert.true(/You attempted to update/.test(message), message)
  })
})
