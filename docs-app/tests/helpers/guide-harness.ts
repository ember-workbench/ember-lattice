// Harnesses for the guide's own pages: the page frame (prose, contents, examples) and the API
// reference of a package. The guide parts have few roles, so the reads use the guide's classes
// and `data-test-*` attributes in the page, as the Lattice harnesses do for their in-page reads.
import { ComponentHarness, Harness, role } from '@harnessed-ts/core'
import { settled } from '@ember/test-helpers'

const PREFIX = 'docs-app guide harness:'

function one(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector)
  if (found === null) throw new Error(`${PREFIX} nothing matched ${selector}.`)
  return found
}

function textOf(element: Element | null): string | null {
  return element === null ? null : (element.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** A guide page: its main part, its contents (the side bar) and its examples. */
@Harness({ host: role('main') })
export class GuidePageHarness extends ComponentHarness {
  /** The text of the page error (`.guide-error`), or null when the page loaded. */
  async error(): Promise<string | null> {
    return textOf(document.querySelector('.guide-error'))
  }

  /** The text of the page title (the `h1` of the prose), or null when the page has none. */
  async title(): Promise<string | null> {
    return textOf(document.querySelector('.guide-prose h1'))
  }

  /**
   * The `id` of each section heading (`h2[id]`, not in an example) that has no anchor link to
   * itself (`a.heading-anchor` with `href="#<id>"`). Empty when each heading can be shared.
   */
  async headingsWithoutAnchor(): Promise<string[]> {
    const headings = document.querySelectorAll('.guide-prose h2[id]:not(.example h2)')
    return [...headings]
      .filter(h => h.querySelector('a.heading-anchor')?.getAttribute('href') !== `#${h.id}`)
      .map(h => h.id)
  }

  /** The name of each example (`data-test-example`) on the page that has no preview yet. */
  async examplesWithoutPreview(): Promise<string[]> {
    return [...document.querySelectorAll('[data-test-example]')]
      .filter(e => e.querySelector('.example-loading') || !e.querySelector('.example-preview'))
      .map(e => e.getAttribute('data-test-example') ?? '')
  }

  /** The label of each section in the contents, in order, without the list of its pages. */
  async sections(): Promise<string[]> {
    return [...document.querySelectorAll('.guide-sidebar nav > ul > li')].map(li =>
      [...li.childNodes]
        .filter(node => !(node instanceof HTMLUListElement))
        .map(node => node.textContent)
        .join('')
        .trim(),
    )
  }

  /** The text of the link of the page that shows (`a.active` in the contents), or null. */
  async activeLink(): Promise<string | null> {
    return textOf(document.querySelector('.guide-sidebar a.active'))
  }
}

/** The API reference of a package (`PackageReference`): its modules and their exports. */
@Harness({ host: role('main') })
export class ApiReferenceHarness extends ComponentHarness {
  /** The text of the count line (`data-test-api-count`), for example `3 modules, 40 exports.`. */
  async count(): Promise<string | null> {
    return textOf(document.querySelector('[data-test-api-count]'))
  }

  /** The ID of each module (`data-test-api-module`), in order. */
  async moduleIds(): Promise<string[]> {
    return [...document.querySelectorAll('[data-test-api-module]')].map(
      module => module.getAttribute('data-test-api-module') ?? '',
    )
  }

  /** True when the module (a `details` element) is open. */
  async isOpen(id: string): Promise<boolean> {
    return this.#module(id).hasAttribute('open')
  }

  /** The text of the summary of a module. */
  async summary(id: string): Promise<string> {
    return textOf(this.#module(id).querySelector('summary')) ?? ''
  }

  /** Clicks the summary of a module: it opens or closes the module. */
  async toggle(id: string): Promise<void> {
    const summary = this.#module(id).querySelector<HTMLElement>(':scope > summary')
    if (summary === null) throw new Error(`${PREFIX} the module "${id}" has no summary.`)
    summary.click()
    await settled()
  }

  /** The text of the import line of a module (`pre.api-import`), or null when it is closed. */
  async importText(id: string): Promise<string | null> {
    return textOf(this.#importLine(id))
  }

  /** True when Shiki highlights the import line of a module (the `shiki` class). */
  async isImportHighlighted(id: string): Promise<boolean> {
    return this.#importLine(id)?.classList.contains('shiki') ?? false
  }

  /** The tokens of the import line of a module (`.line > span`), in order. */
  async importTokens(id: string): Promise<string[]> {
    const tokens = this.#importLine(id)?.querySelectorAll('.line > span') ?? []
    return [...tokens].map(token => token.textContent ?? '')
  }

  /** The kind of an export (`data-test-api-kind`): for example `function` or `component`. */
  async exportKind(name: string): Promise<string | null> {
    return textOf(this.#export(name).querySelector('[data-test-api-kind]'))
  }

  /** The text of the docs of an export. */
  async exportText(name: string): Promise<string> {
    return textOf(this.#export(name)) ?? ''
  }

  /** The names of the arguments in the signature of a component export, for example `@label`. */
  async componentArgs(name: string): Promise<string[]> {
    const args = this.#export(name).querySelectorAll(
      '.typedoc__component-signature__arg .typedoc__name',
    )
    return [...args].map(arg => textOf(arg) ?? '')
  }

  #importLine(id: string): Element | null {
    return this.#module(id).querySelector('pre.api-import')
  }

  #module(id: string): HTMLElement {
    return one(`[data-test-api-module="${CSS.escape(id)}"]`)
  }

  #export(name: string): HTMLElement {
    return one(`[data-test-api-export="${CSS.escape(name)}"]`)
  }
}
