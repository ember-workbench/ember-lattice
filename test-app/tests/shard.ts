// CI runs the suite in parts, each in its own job: `tests/index.html?shard=<name>` (EMBER_SHARD in
// testem.cjs). With no `shard` in the address, all the tests run. QUnit asks the filter when a
// test registers, so tests/index.html loads this file before the test files.
import * as QUnit from 'qunit'

/** The parts. ci.yml has the same list, and scripts/release-workflows.test.mjs compares them. */
export const SHARDS = ['slow', '1', '2'] as const
export type Shard = (typeof SHARDS)[number]

export interface TestInfo {
  module: string
  testId: string
}

/** The spikes, the bench page and the performance modules: 5% of the tests, 40% of the time. */
const SLOW = /^(Spike|Bench)\b|\| performance$/

/** The one shard that runs a test. The ID of a test is a hash of its module and its name. */
export function shardOf({ module, testId }: TestInfo): Shard {
  if (SLOW.test(module)) return 'slow'
  return parseInt(testId, 16) % 2 === 0 ? '1' : '2'
}

const shard = new URLSearchParams(location.search).get('shard')
// A name that is not in SHARDS runs no test, and QUnit fails a run with no test.
// `@types/qunit` does not have `testFilter` yet.
if (shard !== null) {
  Object.assign(QUnit.config, { testFilter: (info: TestInfo) => shardOf(info) === shard })
}
