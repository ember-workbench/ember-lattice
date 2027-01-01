// The parts of a field that holds a formula: the formula bar and the cell editor use them.
import { on } from '@ember/modifier'
import { modifier } from 'ember-modifier'
import type { TOC } from '@ember/component/template-only'
import type { FormulaEntry } from './formula-entry.ts'
import type { RefToken } from './formula-text.ts'

/** The style of the input that places its text. An app can change it. */
const BOX = [
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'font-variant-numeric',
  'letter-spacing',
  'text-align',
  'margin',
  'padding',
  'border-width',
] as const

/** Puts the colored copy over the text of its input, also when the input scrolls. */
// It reads the tokens, so it runs again when the text changes.
const overInput = modifier((copy: HTMLElement, [tokens]: [RefToken[]]) => {
  const input = copy.previousElementSibling
  if (tokens.length === 0 || !(input instanceof HTMLInputElement)) return
  const style = getComputedStyle(input)
  for (const name of BOX) copy.style.setProperty(name, style.getPropertyValue(name))
  const follow = () => (copy.scrollLeft = input.scrollLeft)
  follow()
  // A caret key scrolls the text before the browser sends `scroll`.
  const events = ['scroll', 'keyup', 'input', 'select'] as const
  for (const name of events) input.addEventListener(name, follow)
  return () => {
    for (const name of events) input.removeEventListener(name, follow)
  }
})

/** The signature of the call at the caret, and what the mouse can do there. */
export const FormulaHint: TOC<{ Args: { entry: FormulaEntry } }> = <template>
  {{#if @entry.helpIds}}
    <div class='lt-sheet-hints'>
      {{#if @entry.hint}}
        <span class='lt-sheet-hint' role='tooltip' id={{@entry.hintId}}>{{@entry.hint}}</span>
      {{/if}}
      {{#if @entry.tip}}
        <span class='lt-sheet-tip' id={{@entry.tipId}}>{{@entry.tip}}</span>
      {{/if}}
    </div>
  {{/if}}
</template>

/** The functions that start with the name at the caret. */
const FunctionList: TOC<{ Args: { entry: FormulaEntry } }> = <template>
  <ul
    class='lt-sheet-note lt-sheet-help'
    role='listbox'
    id={{@entry.listId}}
    aria-label={{@entry.l.t 'sheet.functions'}}
  >
    {{#each @entry.help as |fn index|}}
      <li
        class='lt-sheet-fn'
        role='option'
        id={{@entry.optionId index}}
        aria-selected={{if (@entry.isHelpActive index) 'true' 'false'}}
        {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A press must not take the focus from the field. }}
        {{on 'mousedown' (@entry.onOptionDown fn)}}
      >{{@entry.signatureOf fn}}</li>
    {{/each}}
  </ul>
</template>

/**
 * The input, a copy of its text with the colors of the refs, and the function list. The copy is
 * over the input and gets no events. The attributes go on the input.
 */
export const FormulaField: TOC<{
  Element: HTMLInputElement
  Args: { entry: FormulaEntry; isOpen: boolean; value: string }
  Blocks: { default: [] }
}> = <template>
  {{#let (if @isOpen @entry.helpOpen) as |isListOpen|}}
    <span class='lt-sheet-field' data-colored={{if @entry.isColored 'true'}}>
      <input
        role='combobox'
        aria-autocomplete='list'
        aria-expanded={{if isListOpen 'true' 'false'}}
        aria-controls={{if isListOpen @entry.listId}}
        aria-activedescendant={{if isListOpen @entry.activeOption}}
        spellcheck='false'
        autocomplete='off'
        value={{@value}}
        ...attributes
        {{on 'focus' @entry.onFieldFocus}}
        {{on 'keyup' @entry.readCaret}}
        {{on 'click' @entry.readCaret}}
      />
      {{#if @entry.isColored}}
        <span class='lt-sheet-refs' aria-hidden='true' {{overInput @entry.tokens}}>{{#each
            @entry.tokens
            as |token|
          }}<span data-ref={{token.color}}>{{token.text}}</span>{{/each}}</span>
      {{/if}}
      <span class='lt-sheet-under'>
        {{#if isListOpen}}
          <FunctionList @entry={{@entry}} />
        {{/if}}
        {{yield}}
      </span>
    </span>
  {{/let}}
</template>
