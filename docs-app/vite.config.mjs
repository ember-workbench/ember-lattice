import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { extensions, classicEmberSupport, ember } from '@embroider/vite'
import { babel } from '@rollup/plugin-babel'
import { kolay } from 'kolay/vite'
import { joineryCss } from './joinery-css.mjs'
import { apiDocs } from './api-docs.mjs'

/**
 * The packages the Reference section documents, one page each (app/templates/reference/), from
 * their type declarations: TypeDoc reads each one's `exports` types, so build the packages first.
 * The guide's tests read the same list.
 */
const API_PACKAGES = JSON.parse(readFileSync(new URL('./app/api-packages.json', import.meta.url)))

export default defineConfig({
  // The guide is served from ember-workbench.dev/lattice/guide/.
  base: process.env.LATTICE_GUIDE ? '/lattice/guide/' : '/',
  plugins: [
    classicEmberSupport(),
    ember(),
    // TypeDoc renders <APIDocs> from these packages' type declarations, and apiDocs() refines
    // what it writes for the reference (see api-docs.mjs).
    kolay({ packages: API_PACKAGES }),
    apiDocs({ packages: API_PACKAGES }),
    // Every Joinery style, scoped to the previews that pick it, and the base colours' tokens.
    joineryCss(),
    babel({ babelHelpers: 'runtime', extensions }),
  ],
  build: {
    // TypeDoc's browser renderer (behind <APIDocs>) looks reflections up by class name.
    rolldownOptions: { output: { keepNames: true } },
  },
  optimizeDeps: {
    // Kolay injects its virtual modules at runtime.
    exclude: ['kolay'],
    // With Kolay left out of pre-bundling, so are its dependencies, and the dev server sends them
    // to the browser as they are. Two in its markdown pipeline are CommonJS, which a browser can't
    // import: `debug` (micromark's development build imports it) and `extend` (from unified).
    include: [
      'kolay > remark-parse > mdast-util-from-markdown > micromark > debug',
      'kolay > unified > extend',
    ],
  },
})
