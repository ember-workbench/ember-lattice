#!/usr/bin/env node
//
// Copies the LICENSE.md and the NOTICE of the repository into a package. The tarball then
// has the Lattice licence and the notices of the TanStack code that Lattice ports.
//
//   node ../../scripts/legal-files.mjs .   # from a package: the command its `prepack` runs
//
// The root files are the only copies in git. Each package lists both files in `files`, and
// its `prepack` copies them in before the build. publish-npm refuses a
// tarball that does not have them (legal-files in .github/workflows/release.yml).
import { copyFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The files every published package carries from the root. */
export const LEGAL_FILES = ['LICENSE.md', 'NOTICE']

/** Copies the root's legal files into `packageDir`, replacing any copies already there. */
export function copyLegalFiles(packageDir, root = ROOT) {
  for (const file of LEGAL_FILES) copyFileSync(join(root, file), join(packageDir, file))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2]
  if (!target) {
    process.stderr.write('usage: node scripts/legal-files.mjs <package directory>\n')
    process.exit(2)
  }
  copyLegalFiles(resolve(target))
}
