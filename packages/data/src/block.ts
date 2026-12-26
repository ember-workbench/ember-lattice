// One block of rows and the Switchyard machine that runs its loading state (plan 5.2,
// decision 20). Only the load path goes through the machine. Scroll and render read the tracked
// `rows` and `state` fields of the block, never the machine.
import { tracked } from '@glimmer/tracking'
import { Machine, State, transition } from '@switchyard-ts/core'
import type { RowsResponse } from '@ember-lattice/protocol'

export class BlockState extends State {
  declare private readonly brand: never
  static Idle = BlockState.of('idle')
  static Loading = BlockState.of('loading')
  static Loaded = BlockState.of('loaded')
  static Stale = BlockState.of('stale')
  static Reloading = BlockState.of('reloading')
  static Failed = BlockState.of('failed')
}

export class BlockMachine extends Machine<BlockState> {
  static override strict = true

  @transition({ from: BlockState.Idle, to: BlockState.Loading })
  load() {}

  @transition({ from: [BlockState.Loading, BlockState.Reloading], to: BlockState.Loaded })
  resolve() {}

  @transition({ from: [BlockState.Loading, BlockState.Reloading], to: BlockState.Failed })
  fail() {}

  @transition({ from: BlockState.Loaded, to: BlockState.Stale })
  invalidate() {}

  @transition({ from: BlockState.Stale, to: BlockState.Reloading })
  reload() {}

  @transition({ from: BlockState.Failed, to: BlockState.Loading })
  retry() {}

  /** An aborted load. A block with rows keeps them and stays stale. */
  @transition({ from: BlockState.Loading, to: BlockState.Idle })
  cancel() {}

  @transition({ from: BlockState.Reloading, to: BlockState.Stale })
  cancelReload() {}
}

/** The states in which a block has a request in flight. */
export const isBusy = (state: BlockState) =>
  state === BlockState.Loading || state === BlockState.Reloading

export class Block<Row> {
  /** The mirror of the machine state, for render. */
  @tracked state: BlockState = BlockState.Idle
  @tracked rows: readonly Row[] = []
  error: unknown = null
  response: RowsResponse<Row> | null = null
  readonly machine = new BlockMachine()
  private controller: AbortController | null = null
  /** The rows changed after the request in flight, so its answer can be old. */
  private changed = false
  /** The number of the last change of the rows before the request, when the model counts them. */
  asOf = 0

  readonly index: number
  /** The first row of the block in its level. */
  readonly start: number

  constructor(index: number, start: number) {
    this.index = index
    this.start = start
    this.machine.subscribe(m => {
      if (m.state !== this.state) this.state = m.state
    })
  }

  get busy() {
    return isBusy(this.state)
  }

  /** Start a load (from idle, stale or failed) and give its signal. Null: no load to start. */
  begin(): AbortSignal | null {
    const m = this.machine
    if (m.can.load) m.load()
    else if (m.can.reload) m.reload()
    else if (m.can.retry) m.retry()
    else return null
    this.changed = false
    this.controller = new AbortController()
    return this.controller.signal
  }

  /** The answer came. When the rows changed during the load, the block is stale, not loaded. */
  finish(response: RowsResponse<Row>) {
    this.controller = null
    this.response = response
    this.rows = response.rows
    this.error = null
    this.machine.resolve()
    if (this.changed) this.machine.invalidate()
  }

  failWith(error: unknown) {
    this.controller = null
    this.error = error
    this.machine.fail()
  }

  /** Abort the request in flight. */
  abort() {
    this.controller?.abort()
    this.controller = null
    if (this.machine.can.cancel) this.machine.cancel()
    else if (this.machine.can.cancelReload) this.machine.cancelReload()
  }

  /** The rows changed. A block with a request in flight keeps it, and is stale after the answer. */
  invalidate() {
    if (this.busy) this.changed = true
    else if (this.machine.can.invalidate) this.machine.invalidate()
  }

  /** Replace the rows in place (a live update). */
  replaceRows(rows: readonly Row[]) {
    this.rows = rows
  }
}
