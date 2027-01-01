import { module, test } from 'qunit'
import {
  render,
  settled,
  setupContext,
  setupRenderingContext,
  teardownContext,
} from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { setupRenderingTest } from 'ember-qunit'
import { renderError } from './render-error.gts'

class Counter {
  @tracked count = 0
}

const fail = (): string => {
  throw new Error('this render fails')
}

/** Runs `body` as a rendering test does: with its own owner and its own root element. */
async function inRenderingTest(body: () => Promise<void>) {
  // QUnit resets the fixture for each test, so each test also gets a new root element.
  const old = document.querySelector('#ember-testing')!
  old.replaceWith(old.cloneNode(false))
  const context = await setupContext({})
  await setupRenderingContext(context)
  try {
    await body()
  } finally {
    await teardownContext(context)
  }
}

module('Helpers | renderError', function () {
  module('in a test', function (hooks) {
    setupRenderingTest(hooks)

    test('gives the message of the error, one time', async function (assert) {
      assert.deepEqual(await renderError(<template>{{(fail)}}</template>), ['this render fails'])
    })

    test('gives no message when the render has no error', async function (assert) {
      assert.deepEqual(
        await renderError(
          <template>
            <p>text</p>
          </template>,
        ),
        [],
      )
      assert.dom('p').hasText('text')
    })
  })

  test('leaves no render root that warns in the tests after it', async function (assert) {
    await inRenderingTest(async () => {
      assert.deepEqual(await renderError(<template>{{(fail)}}</template>), ['this render fails'])
    })

    const warnings: string[] = []
    const original = console.warn
    console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(' '))
    try {
      await inRenderingTest(async () => {
        // Ember renders the other roots again only after a change of tracked state.
        const counter = new Counter()
        await render(
          <template>
            <p>{{counter.count}}</p>
          </template>,
        )
        counter.count = 1
        await settled()
        assert.dom('p').hasText('1')
      })
    } finally {
      console.warn = original
    }
    assert.deepEqual(
      warnings.filter(text => text.includes('Attempted to rerender')),
      [],
    )
  })
})
