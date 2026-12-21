// The layout rules of the board DOM (docs/prd/2026-12-01-m3-list-board-contract/index.html, sections 2 and 3), for the
// tests. Load it after `ListStyles`. shortcut: a copy of the structural rules until
// @ember-lattice/theme ships them; then load the theme here and delete this file.
const BoardStyles = <template>
  <style>
    @layer lattice {
      :where(.lt-board) {
        position: relative;
        display: flex;
        gap: 0.5rem;
        align-items: flex-start;
        font: 14px/1.2 sans-serif;
        color: var(--lt-fg, CanvasText);
        background: var(--lt-bg, Canvas);
      }
      /* A fixed width: a change of the count text must not resize the measured cards. */
      :where(.lt-board-lane) {
        position: relative;
        flex: 0 0 auto;
        inline-size: 200px;
        border: 1px solid var(--lt-border-color, GrayText);
      }
      :where(.lt-board-lane-title) {
        margin: 0;
        padding: 0.25rem 0.5rem;
        font-size: 1em;
        background: var(--lt-header-bg, Canvas);
        color: var(--lt-header-fg, CanvasText);
      }
      :where(.lt-board-lane .lt-list-root) {
        inline-size: auto;
      }
      :where(.lt-board-lane .lt-list) {
        block-size: 300px;
      }
      /* A mouse drag must not select the text of the cards. A list or a board in a card does
         not inherit the room of the gap. */
      :where(.lt-board-card) {
        --lt-board-gap: initial;
        user-select: none;
      }
      :where(.lt-board-drop-line) {
        position: absolute;
        inset-inline: 0;
        block-size: 2px;
        margin-block-start: -1px;
        background: var(--lt-focus-ring, Highlight);
        pointer-events: none;
      }
      /* @dropPlace='gap': the slot at the gap, the source card out of the flow, and the room of
         the gap at the end of the list of the lane (not of a list in a card). The board sets the
         place of the slot inline. */
      :where(.lt-board-drop-slot) {
        position: absolute;
        box-sizing: border-box;
        background: color-mix(in oklch, var(--lt-focus-ring, Highlight) 15%, transparent);
        pointer-events: none;
      }
      :where(.lt-board[data-drop-place="gap"] .lt-board-card[data-drag-source]) {
        visibility: hidden;
      }
      :where(
        .lt-board[data-drop-place="gap"]
          > :is(.lt-board-lane, .lt-board-swimlane > .lt-board-lane)
          > .lt-list-root
          > .lt-list
          > .lt-list-scroller
          > .lt-list-sizer
      ) {
        margin-block-end: var(--lt-board-gap, 0px);
      }
      :where(.lt-board-drag-preview) {
        opacity: 0.8;
        box-shadow: 0 2px 8px rgb(0 0 0 / 30%);
        background: var(--lt-bg, Canvas);
      }
      /* @swimlanes: one row for each swimlane, with its title on the full width. */
      :where(.lt-board[data-swimlanes]) {
        flex-direction: column;
      }
      :where(.lt-board-swimlane) {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }
      :where(.lt-board-swimlane-title) {
        flex: 0 0 100%;
        margin: 0;
        font-size: 1em;
      }
      :where(.lt-board-swimlane .lt-list) {
        block-size: 150px;
      }
      :where(.lt-list-item[data-picked-up]) {
        outline: 2px dashed var(--lt-focus-ring, Highlight);
        outline-offset: -2px;
      }
    }
  </style>
</template>

export default BoardStyles
