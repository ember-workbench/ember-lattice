# Lattice

The plan and every decision behind it: the PRD page `docs/prd/2026-12-01-lattice-plan/index.html`.
Change a decision only with the maintainer's agreement, and record the change at the top of
the plan (the **Changes** list in its Summary section) and in its changelog. Each spike and
each design choice gets an ADR page in `docs/adr/`. See "Plans and decisions".

## Skillsaw

When working in this repository, use the Skillsaw skills that apply to your task.

## The gate

Run the gate; do not assume it. Use Node 24: prefix each command with
`volta run --node 24.11.1`.

- `pnpm build`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm format:check`
- `pnpm test` (Vitest: the plain TypeScript packages and the scripts)
- `pnpm test:ember` (the Ember packages and the spikes, in `test-app`). CI runs it in the parts
  of `test-app/tests/shard.ts`, each with `EMBER_SHARD=<part>`

## Rules

- Write the test first, and see it fail.
- The port: port the TanStack test file first, see it fail, then port the source. Add each
  ported file to `PORT_MAP.md` with its upstream path and version.
- Lattice has no dependency on any `@tanstack/*` package. The upstream source for the port is
  in `.upstream/` (not in git; `pnpm upstream:diff` fetches it).
- Core and virtual import nothing from Joinery, Formwright or Switchyard.
- `protocol` imports nothing from Ember.
- Scroll, virtualization and cell render never go through a Switchyard machine.
- Every render test ends in an axe audit.
- Guide tests (`docs-app/tests/examples/`) use the harnesses of `@ember-lattice/test-support`
  (`GridHarness`, `ListHarness`, `BoardHarness` and the others), not CSS selectors. When a test
  needs an action or a read that a harness does not have, add it to the harness, with a harness
  test in `test-app/tests/test-support/`.
- Type checks use `@sindresorhus/is`, not `typeof`, where a check is needed at runtime.
- Write all prose in ASD-STE100 Simplified Technical English.

## Plans and decisions

The plan, the M2 and M3 contracts and the ADRs are skillsaw pages: one HTML file for each, and
the HTML is the source. `docs/index.html` is their knowledge base. The site has it at
https://ember-workbench.dev/lattice/docs/index.html. Do not write a new plan, contract or ADR
in Markdown.

- A new decision: `npx @skillsaw/cli adr new <slug> --title "<Decision>" --owner "<Deciders>" --prd docs/prd/2026-12-01-lattice-plan`.
- After you edit a page: `npx @skillsaw/cli adr build <file>` (or `prd build`), then
  `npx @skillsaw/cli tree build`. Do not edit `docs/adr/index.html`, `docs/prd/index.html`,
  `docs/index.html` or `docs/*/_assets/`: the CLI writes them.
- `docs/tree.json` places the pages in the knowledge base. Its `up` link goes to the Ember
  Workbench knowledge base.
- The pages that came from Markdown keep the text of the Markdown file. A section that the
  Markdown file did not have says "Not recorded in the original ADR" (or plan), so
  `adr check` and `prd check` report those sections.
- `pnpm site:build` writes the knowledge base as one bundle into `docs/site/docs/`
  (`pnpm site:docs`, with `skillsaw publish tree`), and `pages.yml` publishes it with the site.
  An old page address opens the page in the viewer of the bundle.
