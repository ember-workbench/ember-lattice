import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { on } from '@ember/modifier'
import { Button } from '@ember-joinery/ember'
import { LatticeList } from '@ember-lattice/ember'
import type { ListUserScroll } from '@ember-lattice/ember'

interface Row {
  id: string
  kind: 'file' | 'line'
  /** The index of the file of the row. */
  file: number
  text: string
}

const FILES = 30

/** A diff: for each file, one file row and 6 to 14 line rows. */
const rows: Row[] = Array.from({ length: FILES }, (_, file) => [
  { id: `f${file}`, kind: 'file' as const, file, text: `src/part-${file + 1}.ts` },
  ...Array.from({ length: 6 + ((file * 5) % 9) }, (_, line) => ({
    id: `f${file}-${line}`,
    kind: 'line' as const,
    file,
    text: `+ const value${line + 1} = ${line + 1}`,
  })),
]).flat()

const idOf = (row: Row) => row.id
const isFile = (row: Row) => row.kind === 'file'
/** A file row is taller than a line row. The list uses the estimate until it measures the row. */
const estimate = (row: Row) => (row.kind === 'file' ? 40 : 22)

export default class SurfacesListDiff extends Component {
  /** The handle: the buttons scroll the list with it. */
  list = LatticeList.handle()
  /** The file at the top of the view. */
  @tracked file = 0
  /** True while the user scrolls the list. */
  @tracked scrolling = false

  get status() {
    if (this.scrolling) return 'You scroll the diff.'
    return `File ${this.file + 1} of ${FILES} is at the top.`
  }

  go = (step: number) => {
    this.file = Math.min(Math.max(this.file + step, 0), FILES - 1)
    this.list.scrollToItem(`f${this.file}`)
  }

  next = () => this.go(1)
  previous = () => this.go(-1)

  /** At the end of a scroll of the user, the file of the first row in the view is the file. */
  scrolled = (scroll: ListUserScroll) => {
    this.scrolling = scroll.scrolling
    const row = rows[scroll.firstIndex]
    if (!scroll.scrolling && row) this.file = row.file
  }

  <template>
    <div class='demo'>
      <div class='demo-controls'>
        <Button @variant='outline' {{on 'click' this.previous}}>Previous file</Button>
        <Button @variant='outline' {{on 'click' this.next}}>Next file</Button>
        <span role='status' data-test-diff-status>{{this.status}}</span>
      </div>
      <div class='demo-frame'>
        <LatticeList
          @items={{rows}}
          @label='Diff'
          @getItemId={{idOf}}
          @estimateSize={{estimate}}
          @handle={{this.list}}
          @onUserScroll={{this.scrolled}}
          as |row|
        >
          {{#if (isFile row)}}
            {{! In a list, each item holds its own focusable content. }}
            <a class='demo-diff-file' href='#{{row.id}}'>{{row.text}}</a>
          {{else}}
            <code class='demo-diff-line'>{{row.text}}</code>
          {{/if}}
        </LatticeList>
      </div>
    </div>
  </template>
}
