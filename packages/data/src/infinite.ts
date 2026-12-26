// The infinite row model (plan 5.2): blocks of `blockSize` rows, an LRU block cache, and the
// sort and filter on the server.
import { tracked } from '@glimmer/tracking'
import type { TableFeatures } from '@ember-lattice/core'
import type { Aggregate, Transaction } from '@ember-lattice/protocol'
import { BaseRowModel, type RowModelOptions } from './base.ts'
import { BlockState, type Block } from './block.ts'
import { BlockCache, checkBlockOptions } from './block-cache.ts'
import { CountRequest } from './count-request.ts'
import { toRowsRequest } from './request.ts'

export interface InfiniteRowModelOptions<
  TFeatures extends TableFeatures,
  Row extends object,
> extends RowModelOptions<TFeatures, Row> {
  /** Rows in one block. Default 100. */
  blockSize?: number
  /** Blocks in the cache. Default 10. */
  maxBlocks?: number
  aggregate?: ReadonlyArray<Omit<Aggregate, 'as'>>
}

export class InfiniteRowModel<
  TFeatures extends TableFeatures,
  Row extends object,
> extends BaseRowModel<TFeatures, Row> {
  readonly blockSize: number
  readonly cache: BlockCache<Row>
  /** The total from the server, or null when it is not known. */
  @tracked private count: number | null = null
  /** The rows known to exist, when the count is not known. */
  @tracked private seen = 0
  private countRequest = new CountRequest<Row>()
  /** The rows changed, and no block showed the end of the rows after that. */
  private endMoved = false
  private key: string | null = null

  /**
   * A function that makes the model from a table, for `@rowModel` of a grid in the template form:
   * the grid makes the table from its declarations, then calls the function (ADR 0028). The grid
   * gives that table the `manual*` options. Give it the features of the query in `@features`.
   * The model has the row type of `source`, so the grid has it too.
   */
  static forGrid<TFeatures extends TableFeatures, Row extends object>(
    options: Omit<InfiniteRowModelOptions<TFeatures, Row>, 'table'>,
  ): (table: object) => InfiniteRowModel<TFeatures, Row> {
    return table => new this({ ...options, table } as InfiniteRowModelOptions<TFeatures, Row>)
  }

  constructor(options: InfiniteRowModelOptions<TFeatures, Row>) {
    super(options)
    this.blockSize = options.blockSize ?? 100
    const maxBlocks = options.maxBlocks ?? 10
    checkBlockOptions(this.blockSize, maxBlocks)
    const aggregate = options.aggregate
    this.cache = new BlockCache<Row>({
      blockSize: this.blockSize,
      maxBlocks,
      request: block =>
        toRowsRequest(this.query, {
          range: { start: block.start, end: block.start + this.blockSize },
          ...(aggregate && { aggregate }),
          count: this.countRequest.wants(block) && this.source.capabilities.count,
        }),
      fetch: (request, signal) => this.source.getRows(request, signal),
      onLoad: (block, response) => this.onLoad(block, response.rows.length, response.count),
      onStale: () => this.schedule(),
      onPending: this.onPending,
    })
  }

  get rowCount(): number | null {
    return this.count
  }

  /** The rows the grid shows: all rows, or the known rows and one block of skeleton rows. */
  get displayCount(): number {
    return this.count ?? this.seen + this.blockSize
  }

  rowAt(index: number) {
    const row = this.cache.rowAt(index)
    return row === undefined ? undefined : this.engineRow(row, index)
  }

  /** The state of the block of a row, or undefined when the cache has no block for it. */
  stateAt(index: number): BlockState | undefined {
    return this.cache.blockOf(index)?.state
  }

  failedAt(index: number): boolean {
    return this.cache.blockOf(index)?.state === BlockState.Failed
  }

  private onLoad(block: Block<Row>, length: number, count: number | undefined) {
    const end = block.start + length
    // The rows changed during the load. The count that another block got after that wins.
    const isOld = block.state === BlockState.Stale
    if (isOld && this.countRequest.isKnown) return
    if (count !== undefined) {
      this.count = count
      if (!isOld) this.countRequest.done()
    } else if (length < this.blockSize) {
      this.count = end
      if (!isOld) this.endMoved = false
    } else this.onFullBlock(end)
  }

  /** A full block with no count loaded: the rows go to `end`, or after it. */
  private onFullBlock(end: number) {
    // A source with no count: a full block at the old end means that more rows can come.
    const hasCount = this.source.capabilities.count
    if (!hasCount && this.endMoved && this.count !== null && end >= this.count) this.count = null
    if (end > this.seen) this.seen = end
  }

  protected flush() {
    const key = this.queryKey
    if (key !== this.key) {
      // A new sort or filter: the cached rows are of the old query.
      if (this.key !== null) this.reset()
      this.key = key
    }
    this.cache.ensure(...this.range)
  }

  private reset() {
    this.cache.refresh(true)
    this.count = null
    this.seen = 0
    this.countRequest.invalidate()
  }

  /** Load the rows again. Without `purge` the old rows stay on screen until the new rows come. */
  refresh({ purge = false }: { purge?: boolean } = {}) {
    if (purge) this.reset()
    else {
      this.cache.refresh(false)
      this.countRequest.invalidate()
      this.endMoved = true
    }
    this.schedule()
  }

  retryFailed() {
    this.cache.retryFailed()
  }

  /**
   * Updates change the loaded rows in place. Adds and removes move rows between blocks, so
   * they make the blocks stale: the blocks load again and keep their rows until then.
   */
  applyTransaction(tx: Transaction<Row>) {
    if (tx.update?.length) this.cache.update(tx.update, row => this.rowId(row))
    if (tx.add?.length || tx.remove?.length) this.refresh()
  }
}
