// The collab wire format, version 1: a copy of the types in
// `@ember-lattice/server` (`src/collab/wire.ts`). Keep the two in step. The test harness
// assigns each server message to these types, so a difference fails the type check.
import type {
  CellChange,
  CellRef,
  CellStyle,
  CellValue,
  RangeRef,
  SheetOp,
} from '@ember-lattice/formula'

/**
 * An op on the wire: a `SheetOp` (the engine ops), or a model op that the engine does not see.
 * `freeze` keeps the counts of frozen rows and columns; 0 and 0 removes the panes.
 * `resizeCols` and `resizeRows` set sizes in px by ID; null goes back to the default size.
 */
export type CollabOp =
  | SheetOp
  | { type: 'setNote'; sheet: string; row: string; col: string; note: string | null }
  | { type: 'freeze'; sheet: string; rows: number; cols: number }
  | { type: 'resizeCols'; sheet: string; sizes: Record<string, number | null> }
  | { type: 'resizeRows'; sheet: string; sizes: Record<string, number | null> }

/** A cell, a selection or a cell in edit mode, as presence. */
export interface Presence {
  cursor: CellRef | null
  selection: RangeRef | null
  /** The cell that the user edits now: a soft lock hint for the other users. */
  editing: CellRef | null
}

export type ClientMessage =
  /** Opens a doc. `sinceSeq` null asks for a snapshot; a number asks for the ops after it. */
  | {
      v: 1
      type: 'join'
      docId: string
      clientId: string
      sinceSeq: number | null
      name?: string
    }
  | {
      v: 1
      type: 'submit'
      docId: string
      clientId: string
      opId: string
      baseSeq: number
      ops: CollabOp[]
    }
  | ({ v: 1; type: 'presence'; docId: string } & Presence)

/** A doc as the server sends it: the `WorkbookDoc` form, with the computed values. */
export interface CollabCell {
  row: string
  col: string
  value?: CellValue
  formula?: string
  computed?: CellValue
  format?: string
  style?: string
  note?: string
}

export interface CollabArea {
  start: { row: string; col: string }
  end: { row: string; col: string }
}

export interface CollabDoc {
  sheets: {
    id: string
    name: string
    rows: string[]
    cols: string[]
    cells: CollabCell[]
    merges?: CollabArea[]
    /** Not there when no row and no column is frozen. */
    frozen?: { rows: number; cols: number }
    /** The column widths that are not the default. Not there when there is none. */
    colSizes?: Record<string, number>
    /** The row heights that are not the default. Not there when there is none. */
    rowSizes?: Record<string, number>
  }[]
  names?: { name: string; ref: string }[]
  styles?: Record<string, CellStyle>
}

export type ServerMessage =
  | { v: 1; type: 'snapshot'; docId: string; seq: number; doc: CollabDoc }
  /** The ops as the server applied them, to every client (the sender too). */
  | {
      v: 1
      type: 'ops'
      docId: string
      seq: number
      clientId: string
      opId: string
      ops: CollabOp[]
      changes: CellChange[]
    }
  /** A submit that the server sequenced before (a resend after a reconnect). */
  | { v: 1; type: 'ack'; docId: string; opId: string; seq: number }
  /** The server applied no op of the submit. `opId` is null when the message did not parse. */
  | { v: 1; type: 'reject'; docId: string; opId: string | null; reason: string }
  | ({ v: 1; type: 'presence'; docId: string; clientId: string; name: string } & Presence)
  | { v: 1; type: 'leave'; docId: string; clientId: string }
