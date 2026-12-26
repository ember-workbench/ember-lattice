import { createHighlighterCore, type HighlighterCore } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'

/**
 * GitHub's high-contrast themes: every token meets WCAG AA contrast on the guide's code
 * backgrounds, light and dark, so the pages pass their axe audits.
 */
export const THEMES = { light: 'github-light-high-contrast', dark: 'github-dark-high-contrast' }

/** The dark theme in the code colours of the Workbench design (`--hk`, `--hs`, `--hf`, `--hn`). */
const WORKBENCH_COLORS = {
  'github-dark-high-contrast': {
    '#f0f3f6': '#ededee',
    '#ff9492': '#cf9bee',
    '#dbb7ff': '#c2a8f2',
    '#addcff': '#7bcf9d',
    '#91cbff': '#8fb7f0',
    '#72f088': '#8fb7f0',
    '#ffb757': '#e6b962',
    '#bdc4cc': '#9da0a6',
  },
}

/** How the pages and the example frames colour their code. */
export const CODE_THEMES = {
  themes: THEMES,
  defaultColor: 'light-dark()',
  colorReplacements: WORKBENCH_COLORS,
} as const

let instance: Promise<HighlighterCore> | undefined

/** One Shiki instance for the pages and the example frames. */
export function highlighter(): Promise<HighlighterCore> {
  return (instance ??= createHighlighterCore({
    themes: [
      import('shiki/themes/github-light-high-contrast.mjs'),
      import('shiki/themes/github-dark-high-contrast.mjs'),
    ],
    langs: [
      import('shiki/langs/typescript.mjs'),
      import('shiki/langs/javascript.mjs'),
      import('shiki/langs/glimmer-ts.mjs'),
      import('shiki/langs/glimmer-js.mjs'),
      import('shiki/langs/handlebars.mjs'),
      import('shiki/langs/css.mjs'),
      import('shiki/langs/html.mjs'),
      import('shiki/langs/bash.mjs'),
      import('shiki/langs/json.mjs'),
      import('shiki/langs/ruby.mjs'),
      import('shiki/langs/python.mjs'),
    ],
    engine: createOnigurumaEngine(() => import('shiki/wasm')),
  }))
}

/**
 * Highlights the code as `lang`, and gives the HTML of a `<pre>`. Give `preClass` to add a class
 * to that `<pre>`.
 */
export async function highlight(
  code: string,
  lang = 'glimmer-ts',
  preClass?: string,
): Promise<string> {
  return (await highlighter()).codeToHtml(code.trimEnd(), {
    lang,
    ...CODE_THEMES,
    transformers: preClass
      ? [
          {
            pre(node) {
              this.addClassToHast(node, preClass)
            },
          },
        ]
      : [],
  })
}
