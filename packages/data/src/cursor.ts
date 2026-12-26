// Cursor (keyset) paging in two directions (plan 5.2): blocks load after the last block and
// before the first block, from an optional anchor cursor. For lists, deep scroll and chats.
import { tracked } from '@glimmer/tracking'
import type { TableFeatures } from '@ember-lattice/core'
import type { CursorRange, RowsResponse, Transaction } from '@ember-lattice/protocol'
import { BaseRowModel, type RowModelOptions } from './base.ts'
import { Block, BlockState } from './block.ts'
import { checkBlockOptions } from './block-cache.ts'
import { toRowsRequest } from './request.ts'

export interface CursorRowModelOptions<
  TFeatures extends TableFeatures,
  Row extends object,
> extends RowModelOptions<TFeatures, Row> {
  /** Rows in one block. Default 100. */
  blockSize?: number
  /** Checked like the other models, but not used yet: see the shortcut in the class. */
  maxBlocks?: number
  /** The anchor: the first block loads after (or before) this cursor. Default: the start. */
  start?: { after?: string; before?: string }
}

type Direction = 'after' | 'before'

// shortcut: cursor mode keeps every loaded block (no eviction); evict at the front with a scroll anchor when lists need it.
export class CursorRowModel<
  TFeatures extends TableFeatures,
  Row extends object,
> extends BaseRowModel<TFeatures, Row> {
  readonly blockSize: number
  private start: { after?: string; before?: string }
  /** The loaded blocks, in row order. */
  @tracked private blocks: Block<Row>[] = []
  /** The block that loads (or failed) at each end. */
  @tracked private edge: Partial<Record<Direction, Block<Row>>> = {}
  @tracked private more: Record<Direction, boolean> = { after: true, before: false }
  /** The number of rows added before the first row. A list keeps its scroll anchor with it. */
  @tracked prepended = 0
  private cursors: Partial<Record<Direction, string>> = {}
  private key: string | null = null
  private nextIndex = 0

  /**
   * A function that makes the model from a table, for `@rowModel` of a grid in the template form:
   * the grid makes the table from its declarations, then calls the function (ADR 0028). The grid
   * gives that table the `manual*` options. Give it the features of the query in `@features`.
   * The model has the row type of `source`, so the grid has it too.
   */
  static forGrid<TFeatures extends TableFeatures, Row extends object>(
    options: Omit<CursorRowModelOptions<TFeatures, Row>, 'table'>,
  ): (table: object) => CursorRowModel<TFeatures, Row> {
    return table => new this({ ...options, table } as CursorRowModelOptions<TFeatures, Row>)
  }

  constructor(options: CursorRowModelOptions<TFeatures, Row>) {
    super(options)
    this.blockSize = options.blockSize ?? 100
    checkBlockOptions(this.blockSize, options.maxBlocks ?? 20)
    this.start = options.start ?? {}
  }

  private get loadedCount() {
    return this.blocks.reduce((n, b) => n + b.rows.length, 0)
  }

  get rowCount(): number | null {
    return this.more.after || this.more.before ? null : this.loadedCount
  }

  /** The loaded rows and one skeleton row at the end while more rows can come. */
  get displayCount(): number {
    return this.loadedCount + (this.more.after ? 1 : 0)
  }

  rowAt(index: number) {
    let at = index
    for (const block of this.blocks) {
      if (at < block.rows.length) return this.engineRow(block.rows[at]!, index)
      at -= block.rows.length
    }
    return undefined
  }

  failedAt(index: number): boolean {
    return index >= this.loadedCount && this.edge.after?.state === BlockState.Failed
  }

  protected flush() {
    const key = this.queryKey
    if (key !== this.key) {
      if (this.key !== null) this.reset()
      this.key = key
    }
    if (this.blocks.length === 0) this.load('after')
    else this.loadNear()
  }

  /** Loads the next block at each end that is near the rows in view. */
  private loadNear() {
    const [first, end] = this.range
    const near = Math.ceil(this.blockSize / 2)
    if (this.more.after && end >= this.loadedCount - near) this.load('after')
    if (this.more.before && first <= near) this.load('before')
  }

  private load(direction: Direction, retry = false) {
    const pending = this.edge[direction]
    if (pending && !(retry && pending.state === BlockState.Failed)) return
    const initial = this.blocks.length === 0
    const block = pending ?? new Block<Row>(this.nextIndex++, 0)
    const signal = block.begin()
    if (!signal) return
    this.edge = { ...this.edge, [direction]: block }
    const cursor = initial ? this.start : { [direction]: this.cursors[direction] }
    this.onPending(1)
    this.source
      .getRows(toRowsRequest(this.query, { range: this.rangeFrom(cursor) }), signal)
      .then(
        response => {
          if (signal.aborted) return
          block.finish(response)
          const { [direction]: _done, ...rest } = this.edge
          this.edge = rest
          this.place(block, response, initial ? 'initial' : direction)
          this.schedule()
        },
        (error: unknown) => {
          if (!signal.aborted) block.failWith(error)
        },
      )
      .finally(() => this.onPending(-1))
  }

  private rangeFrom({ after, before }: { after?: string; before?: string }): CursorRange {
    return {
      limit: this.blockSize,
      ...(after !== undefined && { after }),
      ...(before !== undefined && { before }),
    }
  }

  /** Puts a loaded block at its end of the rows. The first block gives the cursors of both ends. */
  private place(block: Block<Row>, { cursor, rows }: RowsResponse<Row>, at: Direction | 'initial') {
    if (at !== 'before') this.setCursor('after', cursor?.next)
    if (at !== 'after') this.setCursor('before', cursor?.prev)
    if (at === 'before') {
      this.blocks = [block, ...this.blocks]
      this.prepended += rows.length
    } else {
      this.blocks = [...this.blocks, block]
    }
  }

  private setCursor(direction: Direction, cursor: string | undefined) {
    this.cursors[direction] = cursor
    this.more = { ...this.more, [direction]: cursor !== undefined }
  }

  private reset() {
    for (const block of Object.values(this.edge)) block.abort()
    this.blocks = []
    this.edge = {}
    this.more = { after: true, before: false }
    this.cursors = {}
    this.prepended = 0
  }

  /** Cursor blocks depend on each other, so a refresh always purges and starts at the anchor. */
  refresh() {
    this.reset()
    this.schedule()
  }

  retryFailed() {
    for (const direction of ['after', 'before'] as const) {
      if (this.edge[direction]?.state === BlockState.Failed) this.load(direction, true)
    }
  }

  /**
   * Updates change rows in place. A remove drops the row. An add goes at the end (or, with
   * `addIndex: 0`, at the start) only when that end is loaded; else the paging brings it.
   */
  applyTransaction(tx: Transaction<Row>) {
    this.change(tx)
    if (tx.add?.length) this.add(tx.add, tx.addIndex)
  }

  /** Updates and removes rows in place. A block with no such row keeps its rows. */
  private change(tx: Transaction<Row>) {
    const updates = new Map((tx.update ?? []).map(row => [this.rowId(row), row]))
    const removed = new Set(tx.remove ?? [])
    for (const block of this.blocks) {
      if (!block.rows.some(r => updates.has(this.rowId(r)) || removed.has(this.rowId(r)))) continue
      block.replaceRows(
        block.rows
          .filter(r => !removed.has(this.rowId(r)))
          .map(r => updates.get(this.rowId(r)) ?? r),
      )
    }
  }

  private add(add: readonly Row[], index: number | undefined) {
    const first = this.blocks[0]
    const last = this.blocks[this.blocks.length - 1]
    if (index === 0 && first && !this.more.before) {
      first.replaceRows([...add, ...first.rows])
      this.prepended += add.length
    } else if (index === undefined && last && !this.more.after) {
      last.replaceRows([...last.rows, ...add])
    }
  }
}
