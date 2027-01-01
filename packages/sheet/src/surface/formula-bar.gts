// The formula bar of a `LatticeSheet`: the address, the buttons of the edit, the function menu and
// the input. The cell editor shares its state (`FormulaEntry`).
import { on } from '@ember/modifier'
import type { TOC } from '@ember/component/template-only'
import type { FunctionInfo } from '@ember-lattice/formula'
import type { FormulaEntry } from './formula-entry.ts'
import { FormulaField, FormulaHint } from './formula-field.gts'

const FunctionItems: TOC<{ Args: { entry: FormulaEntry; functions: FunctionInfo[] } }> = <template>
  {{#each @functions as |fn|}}
    <button
      type='button'
      class='lt-sheet-fn'
      role='menuitem'
      tabindex='-1'
      {{on 'click' (@entry.chooseFunction fn)}}
    >{{fn.name}}</button>
  {{/each}}
</template>

/** The buttons of the open edit, and the function menu. */
const EditButtons: TOC<{ Args: { entry: FormulaEntry } }> = <template>
  <button
    type='button'
    class='lt-sheet-action'
    aria-label={{@entry.l.t 'sheet.cancelEdit'}}
    disabled={{@entry.isClosed}}
    {{on 'click' @entry.cancel}}
  ><span aria-hidden='true'>✕</span></button>
  <button
    type='button'
    class='lt-sheet-action'
    aria-label={{@entry.l.t 'sheet.acceptEdit'}}
    disabled={{@entry.isClosed}}
    {{on 'click' @entry.accept}}
  ><span aria-hidden='true'>✓</span></button>
  <span class='lt-sheet-functions'>
    <button
      type='button'
      class='lt-sheet-action lt-sheet-insert'
      aria-label={{@entry.l.t 'sheet.insertFunction'}}
      aria-haspopup='menu'
      aria-expanded={{if @entry.menuOpen 'true' 'false'}}
      aria-controls={{if @entry.menuOpen @entry.menuId}}
      disabled={{@entry.disabled}}
      {{on 'click' @entry.toggleMenu}}
    ><span aria-hidden='true'>fx</span></button>
    {{#if @entry.menuOpen}}
      <div
        class='lt-sheet-note lt-sheet-menu'
        role='menu'
        id={{@entry.menuId}}
        aria-label={{@entry.l.t 'sheet.insertFunction'}}
        {{on 'keydown' @entry.onMenuKey}}
        {{on 'focusout' @entry.onMenuLeave}}
      >
        <div role='group' aria-label={{@entry.l.t 'sheet.commonFunctions'}}>
          <FunctionItems @entry={{@entry}} @functions={{@entry.commonFunctions}} />
        </div>
        <div role='group' aria-label={{@entry.l.t 'sheet.allFunctions'}}>
          <span class='lt-sheet-menu-title' aria-hidden='true'>{{@entry.l.t
              'sheet.allFunctions'
            }}</span>
          <FunctionItems @entry={{@entry}} @functions={{@entry.allFunctions}} />
        </div>
      </div>
    {{/if}}
  </span>
</template>

export const FormulaBar: TOC<{ Args: { entry: FormulaEntry } }> = <template>
  {{! The bar keeps the focus in its field: a press on a button is not a move of the focus. }}
  {{! eslint-disable-next-line ember/template-no-invalid-interactive -- The handlers only keep the focus. The controls in the bar have the keys. }}
  <div
    class='lt-sheet-bar'
    {{! eslint-disable-next-line ember/template-no-pointer-down-event-binding -- A press must not take the focus from the field. }}
    {{on 'mousedown' @entry.onBarDown}}
    {{on 'focusin' @entry.onBarFocus}}
    {{on 'focusout' @entry.onBarLeave}}
  >
    <span class='lt-sheet-address' id={{@entry.barId}}>{{@entry.address}}</span>
    {{#if @entry.canEdit}}<EditButtons @entry={{@entry}} />{{/if}}
    <FormulaField
      class='lt-sheet-formula'
      aria-label={{@entry.l.t 'sheet.formula'}}
      aria-describedby={{@entry.barDescribedBy}}
      disabled={{@entry.disabled}}
      readonly={{@entry.isReadOnly}}
      @entry={{@entry}}
      @isOpen={{if @entry.inCell false true}}
      @value={{@entry.text}}
      {{on 'input' @entry.onBarInput}}
      {{on 'keydown' @entry.onBarKey}}
    />
    {{#unless @entry.inCell}}<FormulaHint @entry={{@entry}} />{{/unless}}
  </div>
</template>
