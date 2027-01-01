// The parts of LatticeGrid outside `role=grid`: the messages, the live region and the overlay with
// the context menu and the editors.
import { hash } from '@ember/helper'
import { on } from '@ember/modifier'
import { htmlSafe } from '@ember/template'
import type { TOC } from '@ember/component/template-only'
import { PartMode } from './columns/declarations.gts'
import type { GridColumns } from './columns/declarations.gts'
import type LatticeGrid from './lattice-grid.gts'
import type { GridColumn, GridContextMenuApi, GridEditCell, GridEditing } from './types.ts'

/** The template form: the column has an `<:editor>` block. */
const editorBlockOf = (column: GridColumn) => column.columnDef.meta?.lattice?.editorBlock === true

/** A visually hidden live region: it stays in the accessibility tree. */
const LIVE_STYLE = htmlSafe(
  'position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap',
)

/** The status of the rows, the tooltip, the note, the cell descriptions and the live region. */
export const GridMessages: TOC<{ Args: { grid: LatticeGrid } }> = <template>
  {{#if @grid.overlayMessage}}
    <div
      class='lt-overlay-message'
      role='status'
      aria-label={{@grid.l.t 'grid.status'}}
    >{{@grid.overlayMessage}}</div>
  {{/if}}
  {{#if @grid.tooltip}}
    <div
      class='lt-tooltip'
      role='tooltip'
      id={{@grid.tooltipId}}
      style={{@grid.tooltip.style}}
    >{{@grid.tooltip.text}}</div>
  {{/if}}
  {{#if @grid.note}}
    <div
      class='lt-note'
      role='note'
      id={{@grid.noteId}}
      {{@grid.placeNote @grid.note @grid.tooltip}}
    >{{@grid.note.text}}</div>
  {{/if}}
  {{#if @grid.cellDescriptions.length}}
    <div class='lt-cell-descriptions' hidden>
      {{#each @grid.cellDescriptions as |description|}}
        <span id={{description.id}}>{{description.text}}</span>
      {{/each}}
    </div>
  {{/if}}
  <div class='lt-live' role='status' aria-label={{@grid.l.t 'grid.messages'}} style={{LIVE_STYLE}}>
    <span data-live='message'>{{@grid.liveMessage}}</span>
    <span data-live='edit'>{{@grid.args.editing.message}}</span>
    <span data-live='count'>{{@grid.countMessage}}</span>
  </div>
</template>

/** The errors of the open edit, under its editor. */
const EditorErrors: TOC<{ Args: { errors: ReadonlyArray<string> } }> = <template>
  {{#each @errors as |error|}}
    <div class='lt-editor-error' role='alert'>{{error}}</div>
  {{/each}}
</template>

interface EditorBlocks {
  /** The template form: the declarations of the grid, for the `<:editor>` blocks. */
  default: [GridColumns<never>]
}

/** The editor of the cell in edit: the `<:editor>` block of its column, or the `@editing` editor. */
const CellEditor: TOC<{
  Args: { grid: LatticeGrid; editing: GridEditing; cell: GridEditCell }
  Blocks: EditorBlocks
}> = <template>
  <div
    class='lt-editor'
    data-lt-edit-state={{@editing.state}}
    data-lt-edit-mode={{@grid.editMode}}
    {{@grid.placeEditor @grid.editPosition}}
  >
    {{#if (editorBlockOf @cell.column)}}
      {{#let
        (hash
          cell=@cell
          id=@grid.editorId
          label=(@grid.headerLabelFor @cell.column)
          value=@editing.draft
          onChange=@editing.setDraft
          invalid=@grid.editInvalid
        )
        as |ctx|
      }}
        <PartMode @target={{@cell.column.id}} @part='editor' @ctx={{ctx}} as |g|>{{yield
            g
          }}</PartMode>
      {{/let}}
    {{else}}
      <@editing.Editor
        @cell={{@cell}}
        @id={{@grid.editorId}}
        @label={{@grid.headerLabelFor @cell.column}}
        @value={{@editing.draft}}
        @onChange={{@editing.setDraft}}
        @invalid={{@grid.editInvalid}}
      />
    {{/if}}
    <EditorErrors @errors={{@editing.errors}} />
  </div>
</template>

/** The editor of the row in edit, with one field for each column that can be edited. */
const RowEditorBox: TOC<{ Args: { grid: LatticeGrid; editing: GridEditing } }> = <template>
  {{#let @editing.RowEditor @editing.activeRow as |RowEditor row|}}
    {{#if RowEditor}}
      {{#if row}}
        <div
          class='lt-row-editor'
          role='group'
          aria-label={{@grid.l.t 'grid.editRow' row=@grid.editRowNumber}}
          data-lt-edit-state={{@editing.state}}
          {{@grid.placeRowEditor @grid.editPosition}}
        >
          <RowEditor
            @row={{row}}
            @fields={{@grid.rowEditFields}}
            @values={{@grid.rowDraft}}
            @onChange={{@grid.setRowValue}}
          />
          <EditorErrors @errors={{@editing.errors}} />
        </div>
      {{/if}}
    {{/if}}
  {{/let}}
</template>

/** The context menu and the editors. */
export const GridOverlay: TOC<{
  Args: { grid: LatticeGrid; editing: GridEditing | undefined }
  Blocks: EditorBlocks & { contextMenu: [GridContextMenuApi] }
}> = <template>
  {{! The keys of the editor do not reach role=grid: the overlay is outside it. }}
  {{! eslint-disable-next-line ember/template-no-invalid-interactive -- The keys and the focus are of the editor in the overlay. }}
  <div
    class='lt-overlay'
    {{on 'keydown' @grid.onEditorEscape capture=true}}
    {{on 'keydown' @grid.onEditorKeyDown}}
    {{on 'focusout' @grid.onEditorFocusOut}}
  >
    {{yield
      (hash
        table=@grid.table
        target=@grid.contextTarget
        selection=@grid.selection
        close=@grid.closeMenu
        copyText=@grid.copyText
        pasteText=@grid.pasteText
      )
      to='contextMenu'
    }}
    {{#if @editing}}
      {{#if @editing.active}}
        <CellEditor @grid={{@grid}} @editing={{@editing}} @cell={{@editing.active}} as |g|>{{yield
            g
          }}</CellEditor>
      {{/if}}
      <RowEditorBox @grid={{@grid}} @editing={{@editing}} />
    {{/if}}
  </div>
</template>
