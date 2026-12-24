# @ember-lattice/virtual

Row and column virtualization for Lattice, ported from TanStack Virtual to Ember-native code.

Part of [Lattice](https://ember-workbench.dev/lattice/). Not released yet.

## Use

```gts
import Component from '@glimmer/component'
import { VirtualizerState, VirtualScroll } from '@ember-lattice/virtual'

export default class Rows extends Component {
  state = new VirtualizerState({ count: 10_000, estimateSize: () => 32 })

  <template>
    <div class='rows' {{VirtualScroll this.state}}>
      {{! Set the sizer height to state.totalSize, and each row top to item.start. }}
      {{#each this.state.virtualItems as |item|}}
        <div class='row' data-index={{item.index}}>Row {{item.index}}</div>
      {{/each}}
    </div>
  </template>
}
```

`VirtualizerState` re-renders the template when the visible range changes. The
`VirtualScroll` modifier attaches the scroll element and detaches it when the element goes.

Lists that are taller than 10M px use scaled scroll. See
[ADR 0003](https://ember-workbench.dev/lattice/docs/adr/0003-scaled-scroll/index.html).

The port from TanStack Virtual is in [PORT_MAP.md](PORT_MAP.md).
