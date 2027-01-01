import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import ember from 'eslint-plugin-ember/recommended'
import emberTemplates from 'eslint-plugin-ember/configs/template-lint-migration'
import prettier from 'eslint-config-prettier'
import globals from 'globals'

const emberFiles = [
  'packages/core/**',
  'packages/virtual/**',
  'packages/ember/**',
  'packages/test-support/**',
  'packages/data/**',
  'packages/state/**',
  'packages/data-warp-drive/**',
  'packages/editing/**',
  'packages/ui/**',
  'packages/charts/**',
  'packages/sheet/**',
  'packages/collab/**',
  'packages/marquetry/**',
  'docs-app/**',
  'test-app/**',
]

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-jig/**',
      '**/declarations/**',
      '**/*.d.ts',
      'docs/**',
      'spikes/**',
      'wasm/*/target/**',
      'python/**',
      'ruby/**',
      '.upstream/**',
      'test-app/config/**',
      'docs-app/config/**',
      'docs-app/tmp/**',
      'test-app/tmp/**',
      '**/*.cjs',
      // The shared Ember Workbench footer: copies of the kit, written by its script.
      'scripts/workbench-footer/**',
      'scripts/release-kit/**',
      'docs-app/app/components/workbench-footer.gts',
      'docs-app/app/components/workbench-header.gts',
      // The Ember Workbench "Works on" kit: a copy, checked by scripts/workbench-works-on.test.mjs.
      'scripts/workbench-works-on/**',
      // Build output of the CLI: copies of the package sources, which are linted where they are.
      'packages/cli/registry/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      // Apps extend Lattice types through declaration merging, as in TanStack. A merge
      // interface starts empty; the rule's own option allows empty interfaces (maintainer decision).
      '@typescript-eslint/no-empty-object-type': ['error', { allowInterfaces: 'always' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Tests and build tooling are not in the publishable projects, so they use the tools project.
    files: [
      '*.config.ts',
      'eslint.config.js',
      'packages/*/tsup.config.ts',
      'packages/*/tests/**/*.ts',
    ],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './tsconfig.tools.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  // The Ember packages: `.gts` needs the Ember parser. These rules do not use type information.
  // `emberTemplates` has the rules of ember-template-lint.
  ...[ember.configs.base, ember.configs.gts, ...emberTemplates].map(config => ({
    ...config,
    files: emberFiles,
  })),
  {
    files: emberFiles.map(glob => `${glob}/*.{ts,gts}`),
    languageOptions: {
      parser: ember.parser,
      parserOptions: { projectService: false, project: null },
      globals: globals.browser,
    },
  },
  {
    files: ['packages/ember/src/**/*.gts'],
    rules: {
      // These arguments are data with the name of an event: the state of the drag of a card, and
      // whether the app gave the block of the context menu.
      'ember/template-no-passed-in-event-handlers': [
        'error',
        { ignore: { DragPreview: ['drag'], GridSurface: ['contextMenu'], hash: ['contextMenu'] } },
      ],
    },
  },
  {
    // The guide and the tests show and test components with no style sheet of their own, so the
    // template has the styles: a size for the test to measure, a <style> for an example.
    files: ['{docs-app,test-app}/**/*.gts'],
    rules: {
      'ember/template-no-inline-styles': 'off',
      'ember/template-no-forbidden-elements': ['error', ['html', 'meta', 'script']],
    },
  },
  {
    // The scripts are plain Node modules. No TypeScript project has them.
    files: ['scripts/**/*.mjs', 'packages/cli/**/*.mjs', 'packages/theme/*.mjs'],
    languageOptions: {
      parserOptions: { projectService: false, project: null },
      globals: globals.node,
    },
  },
  {
    // Node tests that drive a browser: the functions for `page.evaluate` run in the page.
    files: ['packages/*/tests-browser/**/*.mjs'],
    languageOptions: {
      parserOptions: { projectService: false, project: null },
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    // The bench harness: Node modules, and functions that Playwright runs in the page.
    files: ['bench/**/*.mjs'],
    languageOptions: {
      parserOptions: { projectService: false, project: null },
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    files: emberFiles.map(glob => `${glob}/*.mjs`),
    languageOptions: {
      parserOptions: { projectService: false, project: null },
      globals: globals.node,
    },
  },
  prettier,
)
