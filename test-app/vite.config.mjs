import { defineConfig } from 'vite'
import { extensions, classicEmberSupport, ember } from '@embroider/vite'
import { babel } from '@rollup/plugin-babel'
import { jig } from '@jig-ts/vite'

export default defineConfig({
  // The demo build is served from ember-workbench.dev/lattice/demo/.
  base: process.env.LATTICE_DEMO ? '/lattice/demo/' : '/',
  plugins: [
    // The stories page: `pnpm start` serves it at /jig/, `pnpm build:jig` builds it to dist-jig.
    jig(),
    // `LATTICE_STORIES_BASE=/lattice/stories/` gives the stories build an absolute base for
    // Pages. With no value, the build keeps the relative base of Jig (it runs from any folder).
    // It comes after jig(), whose config hook sets `base: './'`.
    process.env.LATTICE_STORIES_BASE && {
      name: 'lattice:stories-base',
      config: () => ({ base: process.env.LATTICE_STORIES_BASE }),
    },
    classicEmberSupport(),
    ember(),
    babel({ babelHelpers: 'runtime', extensions }),
  ],
})
