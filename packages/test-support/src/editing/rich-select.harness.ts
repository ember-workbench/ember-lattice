import { ComponentHarness, Harness, role } from '@harnessed-ts/core'
import type { EnvConfig, Selector } from '@harnessed-ts/core'
import { byLabel, pageDocument, PREFIX, sendKey } from '../in-page.ts'

/** One rendered option of the list. */
export interface RichSelectOption {
  text: string
  /** `aria-setsize`: the number of options in the filtered list. */
  setSize: number
  /** `aria-posinset`: the 1-based place of the option in the filtered list. */
  posInSet: number
  selected: boolean
  /** The tag names of the elements in the option, in DOM order: for example a custom item. */
  tags: string[]
}

/**
 * The rich select of `@ember-lattice/editing` (the APG combobox pattern): an input with
 * `role=combobox` that controls a virtualized listbox. Use `RichSelectHarness.named(env, label)`.
 * In a grid editor, the label is the column header label. In-page only.
 */
@Harness({ host: role('combobox') })
export class RichSelectHarness extends ComponentHarness {
  /** The combobox with this accessible name (`aria-label`). */
  static named<T extends RichSelectHarness>(
    this: new (env: EnvConfig, parentScope?: readonly Selector[]) => T,
    env: EnvConfig,
    label: string,
    parentScope: readonly Selector[] = [],
  ): T {
    const select = new this(env, parentScope)
    select._scope = [...parentScope, role('combobox', { name: label })]
    return select
  }

  /** True when the combobox has `aria-expanded=true`. */
  async isExpanded(): Promise<boolean> {
    return this.#input().getAttribute('aria-expanded') === 'true'
  }

  /** The `aria-autocomplete` of the combobox. */
  async autocomplete(): Promise<string | null> {
    return this.#input().getAttribute('aria-autocomplete')
  }

  /** The role of the element that the combobox controls (`aria-controls`), or null. */
  async listRole(): Promise<string | null> {
    return this.#list()?.getAttribute('role') ?? null
  }

  /** The rendered options of the list, in DOM order. A long list renders only a window. */
  async options(): Promise<RichSelectOption[]> {
    const options = this.#list()?.querySelectorAll('[role="option"]') ?? []
    return [...options].map(option => ({
      text: (option.textContent ?? '').trim(),
      setSize: Number(option.getAttribute('aria-setsize')),
      posInSet: Number(option.getAttribute('aria-posinset')),
      selected: option.getAttribute('aria-selected') === 'true',
      tags: [...option.querySelectorAll('*')].map(el => el.localName),
    }))
  }

  /** The text of each rendered option, in DOM order. */
  async optionTexts(): Promise<string[]> {
    return (await this.options()).map(option => option.text)
  }

  /** The option that `aria-activedescendant` names: its text and its selected state, or null. */
  async activeOption(): Promise<{ text: string; selected: boolean } | null> {
    const id = this.#input().getAttribute('aria-activedescendant')
    const option = id ? pageDocument().getElementById(id) : null
    if (option === null) return null
    return {
      text: (option.textContent ?? '').trim(),
      selected: option.getAttribute('aria-selected') === 'true',
    }
  }

  /** Presses a key on the combobox. */
  async press(key: string): Promise<void> {
    sendKey(this.#input(), key)
    await this.self.waitFor('visible')
  }

  /** Types the text into the combobox: the list filters, or `@search` runs. */
  async type(text: string): Promise<void> {
    await this.self.fill(text)
  }

  /** Clicks the one rendered option with this text. */
  async pickOption(text: string): Promise<void> {
    const options = [...(this.#list()?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])]
    const found = options.filter(option => (option.textContent ?? '').trim() === text)
    if (found.length !== 1) {
      throw new Error(`${PREFIX} expected 1 option "${text}", found ${found.length}.`)
    }
    found[0]!.click()
    await this.self.waitFor('visible')
  }

  #input(): HTMLElement {
    const host = this._scope.findLast(selector => selector.type === 'role')
    const name = host?.type === 'role' ? host.options?.name : undefined
    if (name === undefined || name instanceof RegExp)
      throw new Error(`${PREFIX} use RichSelectHarness.named().`)
    return byLabel('combobox', name)
  }

  #list(): HTMLElement | null {
    const id = this.#input().getAttribute('aria-controls')
    return id ? pageDocument().getElementById(id) : null
  }
}
