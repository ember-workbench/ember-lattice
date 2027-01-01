// Rich select: a cell editor that picks a value from a long list (APG combobox with a listbox
// popup). The text filters the list, and the first match is the value (typeahead). The arrow keys,
// Home, End, PageUp and PageDown move the value. The grid owns Enter, Tab and Escape: Enter commits
// the value. `@search` loads the list from a server. `@item` renders each option.
import { fn as partial } from '@ember/helper'
import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { guidFor } from '@ember/object/internals'
import { htmlSafe } from '@ember/template'
import { waitForPromise } from '@ember/test-waiters'
import is from '@sindresorhus/is'
import type Owner from '@ember/owner'
import { getOwner } from '@ember/owner'
import { latticeLocale } from '@ember-lattice/core'
import type { ComponentLike } from '@glint/template'
import type { ControlSignature } from '@ember-formwright/ember'

export interface RichSelectItemSignature {
  Args: { option: unknown; active: boolean }
}

export interface RichSelectArgs {
  /** The values. They are filtered on the client by their label. */
  options?: readonly unknown[]
  /** Loads the values for a text (async). With it, `options` is not used. */
  search?: (text: string) => Promise<readonly unknown[]>
  /** The text of a value. Default: `String(value)`. */
  optionLabel?: (option: unknown) => string
  /** A component for each option. Default: the label. */
  item?: ComponentLike<RichSelectItemSignature>
}

export type RichSelectSignature = ControlSignature<unknown, RichSelectArgs, HTMLInputElement>

const ITEM_HEIGHT = 28
const VISIBLE = 8
const OVERSCAN = 4
// The styles hold numbers only, so they are safe.
const LIST_STYLE = htmlSafe(
  `block-size: ${ITEM_HEIGHT * VISIBLE}px; overflow-y: auto; position: relative`,
)

export default class RichSelect extends Component<RichSelectSignature> {
  // A Formwright control has a fixed signature, so it reads only the owner text.
  get l() {
    return latticeLocale(getOwner(this))
  }

  listId = `${guidFor(this)}-list`
  @tracked text = ''
  @tracked private loaded: readonly unknown[] = []
  @tracked loading = false
  @tracked private scrollTop = 0
  @tracked private activeIndex: number | undefined
  private request = 0

  constructor(owner: Owner, args: RichSelectSignature['Args']) {
    super(owner, args)
    if (args.search) this.load('')
  }

  label = (option: unknown) =>
    this.args.optionLabel ? this.args.optionLabel(option) : String(option ?? '')

  get list(): readonly unknown[] {
    if (this.args.search) return this.loaded
    const all = this.args.options ?? []
    const q = this.text.trim().toLowerCase()
    return q ? all.filter(o => this.label(o).toLowerCase().includes(q)) : all
  }

  /** The active option: the one the keys moved to, else the current value. */
  get active(): number {
    return this.activeIndex ?? this.list.indexOf(this.args.value)
  }

  get activeId() {
    return this.active >= 0 ? `${this.listId}-${this.active}` : undefined
  }

  get spacerStyle() {
    return htmlSafe(`block-size: ${this.list.length * ITEM_HEIGHT}px`)
  }

  listStyle = LIST_STYLE

  // shortcut: fixed-height windowing, not `@ember-lattice/virtual`; upgrade for items of mixed height.
  get rows() {
    const list = this.list
    const start = Math.max(0, Math.floor(this.scrollTop / ITEM_HEIGHT) - OVERSCAN)
    const end = Math.min(list.length, start + VISIBLE + 2 * OVERSCAN)
    const active = this.active
    const rows = []
    for (let i = start; i < end; i++) {
      rows.push({
        option: list[i],
        label: this.label(list[i]),
        id: `${this.listId}-${i}`,
        active: i === active,
        selected: String(i === active),
        posinset: i + 1,
        style: htmlSafe(
          `position: absolute; inset-inline: 0; top: ${i * ITEM_HEIGHT}px; block-size: ${ITEM_HEIGHT}px`,
        ),
      })
    }
    return rows
  }

  private load(text: string) {
    const search = this.args.search
    if (!search) return
    const request = ++this.request
    this.loading = true
    void waitForPromise(
      search(text).then(
        list => this.loadedFor(request, text, list),
        () => this.loadedFor(request, text, []),
      ),
    )
  }

  private loadedFor(request: number, text: string, list: readonly unknown[]) {
    // A newer text has a newer list. After a close, `@onChange` can belong to the next edit.
    if (this.isDestroying || request !== this.request) return
    this.loaded = list
    this.loading = false
    if (text !== '') this.moveTo(0)
  }

  /** Makes option `i` active and the value, and scrolls it into the window. */
  private moveTo(i: number) {
    const list = this.list
    if (list.length === 0) return
    const index = Math.min(Math.max(i, 0), list.length - 1)
    this.activeIndex = index
    this.args.onChange(list[index])
    const element = document.getElementById(this.listId)
    const top = index * ITEM_HEIGHT
    const view = ITEM_HEIGHT * VISIBLE
    let scrollTop = element?.scrollTop ?? this.scrollTop
    if (top < scrollTop) scrollTop = top
    else if (top + ITEM_HEIGHT > scrollTop + view) scrollTop = top + ITEM_HEIGHT - view
    if (element) element.scrollTop = scrollTop
    this.scrollTop = scrollTop
  }

  onInput = (event: Event) => {
    this.text = (event.target as HTMLInputElement).value
    if (this.args.search) {
      this.load(this.text)
    } else {
      this.activeIndex = undefined
      this.moveTo(0)
    }
  }

  onKeyDown = (event: KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowDown: this.active + 1,
      ArrowUp: this.active - 1,
      PageDown: this.active + VISIBLE,
      PageUp: this.active - VISIBLE,
      Home: 0,
      End: this.list.length - 1,
    }
    const next = steps[event.key]
    if (!is.number(next)) return
    event.preventDefault()
    this.moveTo(next)
  }

  onScroll = (event: Event) => (this.scrollTop = (event.target as HTMLElement).scrollTop)

  pick = (index: number) => this.moveTo(index - 1)

  <template>
    <div class='lt-rich-select'>
      <input
        class='lt-rich-select-input'
        id={{@id}}
        name={{@name}}
        type='text'
        role='combobox'
        autocomplete='off'
        aria-autocomplete='list'
        aria-expanded='true'
        aria-controls={{this.listId}}
        aria-activedescendant={{this.activeId}}
        aria-invalid={{if @invalid 'true'}}
        placeholder={{this.label @value}}
        value={{this.text}}
        {{on 'input' this.onInput}}
        {{on 'keydown' this.onKeyDown}}
        ...attributes
      />
      <div
        class='lt-rich-select-list'
        id={{this.listId}}
        role='listbox'
        aria-label={{this.l.t 'editing.richSelect.options'}}
        aria-busy={{if this.loading 'true'}}
        tabindex='-1'
        style={{this.listStyle}}
        {{on 'scroll' this.onScroll}}
      >
        <div style={{this.spacerStyle}}>
          {{#each this.rows key='id' as |row|}}
            <div
              class='lt-rich-select-option'
              id={{row.id}}
              {{! eslint-disable-next-line ember/template-require-context-role -- The listbox is the parent of the spacer. }}
              role='option'
              aria-selected={{row.selected}}
              aria-setsize={{this.list.length}}
              aria-posinset={{row.posinset}}
              data-active={{if row.active 'true'}}
              style={{row.style}}
              {{on 'click' (partial this.pick row.posinset)}}
            >
              {{#if @item}}
                <@item @option={{row.option}} @active={{row.active}} />
              {{else}}
                {{row.label}}
              {{/if}}
            </div>
          {{/each}}
        </div>
      </div>
    </div>
  </template>
}
