import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { htmlSafe } from '@ember/template'
import { LatticeList as List } from '@ember-lattice/ember'
import type { LatticeDefinitions } from './catalog.ts'
import type { SignatureOf } from './types.ts'

type Signature = SignatureOf<LatticeDefinitions['LatticeList']>
type Item = Signature['Args']['props']['items'][number]

const itemId = (item: Item) => item.id

/** The registry component of `LatticeList`: a virtual listbox of the items of the spec. */
export default class LatticeList extends Component<Signature> {
  /** The selection of the user when the spec does not bind `selection`. */
  @tracked private local: ReadonlySet<string> | null = null

  get selection(): ReadonlySet<string> {
    const local = Object.hasOwn(this.args.bindings, 'selection') ? null : this.local
    return local ?? new Set(this.args.props.selection ?? [])
  }

  onSelectionChange = (selection: Set<string>) => {
    this.local = selection
    this.args.update('selection', [...selection])
    void this.args.emit('selectionChange', [...selection])
  }

  get style() {
    return htmlSafe(`block-size: ${this.args.props.height ?? 400}px`)
  }

  <template>
    <div style={{this.style}} ...attributes>
      <List
        @items={{@props.items}}
        @label={{@props.label}}
        @role='listbox'
        @getItemId={{itemId}}
        @selection={{this.selection}}
        @onSelectionChange={{this.onSelectionChange}}
        @multiselect={{@props.multiselect}}
        as |item|
      >
        <div class='lt-mq-item'>
          <strong>{{item.title}}</strong>
          {{#if item.description}}
            <span>{{item.description}}</span>
          {{/if}}
        </div>
      </List>
    </div>
  </template>
}
