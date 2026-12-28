// The pointer mode of an open formula: a press on a cell adds its ref at the caret, and a drag
// changes it to a range (ADR 0017, amendment 2). Each open formula has its own machine, so there
// is no drag without a formula. The grid and the cells do not read the machine.
import { Machine, State, transition } from '@switchyard-ts/core'
import { canPoint, caretAfter } from './formula-text.ts'
import type { FieldText } from './formula-text.ts'

export class PointState extends State {
  declare private readonly brand: never
  /** The user types. A press adds a ref where a value can go. */
  static Typing = PointState.of('typing')
  static Dragging = PointState.of('dragging')
  /** The last ref is pending: the next press replaces it. */
  static Pointed = PointState.of('pointed')
}

export class PointMachine extends Machine<PointState> {
  static override strict = true

  /** The text and the selection of the field after the last event. */
  field: FieldText
  /** The place of the pending ref in the text, or null. */
  span: { start: number; end: number } | null = null

  constructor(field: FieldText) {
    super()
    this.field = field
  }

  get canPoint() {
    return canPoint(this.field.text, this.field.start, this.field.end)
  }

  @transition({
    from: PointState.Typing,
    to: PointState.Dragging,
    guard: (m: PointMachine) => m.canPoint,
  })
  @transition({ from: PointState.Pointed, to: PointState.Dragging })
  press(ref: string) {
    this.put(ref)
  }

  @transition({ from: PointState.Dragging, to: PointState.Dragging })
  move(ref: string) {
    this.put(ref)
  }

  @transition({ from: PointState.Dragging, to: PointState.Pointed })
  release() {}

  /** The user typed, or moved the caret: the ref stays, and it is not pending. */
  @transition({ to: PointState.Typing })
  type(field: FieldText) {
    this.field = field
    this.span = null
  }

  /** Puts the ref in place of the pending ref, or of the selection. */
  private put(ref: string) {
    const { start, end } = this.span ?? this.field
    const { text } = this.field
    this.field = caretAfter(text.slice(0, start) + ref, text.slice(end))
    this.span = { start, end: start + ref.length }
  }
}
