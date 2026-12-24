#!/usr/bin/env node
// The Lattice CLI. `ember-lattice add <component>` copies the source of a Lattice component into
// an Ember app, as the `add` command of shadcn/ui does. `ember-lattice list` shows the
// components. The copy engine is lib/copy.mjs, and the registry that it reads is built from
// copy.config.json by lib/build-registry.mjs.
import { run } from '../lib/copy.mjs'

try {
  process.exitCode = await run(process.argv.slice(2))
} catch (error) {
  process.stderr.write(`${error.message}\n`)
  process.exitCode = 1
}
