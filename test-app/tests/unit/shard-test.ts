import * as QUnit from 'qunit'
import { module, test } from 'qunit'
import { SHARDS, shardOf } from '../shard.ts'
import type { TestInfo } from '../shard.ts'

/** Each test of the suite, also a test that this shard does not run. */
function allTests(): TestInfo[] {
  const { modules } = QUnit.config as unknown as {
    modules: Array<{ name: string; tests: Array<{ testId: string }> }>
  }
  return modules.flatMap(({ name, tests }) => tests.map(({ testId }) => ({ module: name, testId })))
}

module('Unit | shards', function () {
  test('each test of the suite is in one shard, and each shard has tests', function (assert) {
    const tests = allTests()
    const sizes = SHARDS.map(shard => tests.filter(info => shardOf(info) === shard).length)
    assert.strictEqual(
      sizes.reduce((sum, size) => sum + size, 0),
      tests.length,
      `the shards have ${sizes.join(' + ')} of ${tests.length} tests`,
    )
    assert.true(
      sizes.every(size => size > 20),
      sizes.join(', '),
    )
  })

  test('the spikes, the bench page and the performance modules are in the slow shard', function (assert) {
    const shardsOf = (module: string) =>
      ['00000000', '00000001'].map(testId => shardOf({ module, testId }))
    for (const name of ['Spike | S2 row recycling > cost', 'Bench | page', 'Grid | performance'])
      assert.deepEqual(shardsOf(name), ['slow', 'slow'], name)
    assert.deepEqual(shardsOf('Grid | sorting'), ['1', '2'])
  })
})
