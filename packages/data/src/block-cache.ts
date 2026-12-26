// A block cache for one level of rows: blocks of `blockSize` rows, LRU eviction above
// `maxBlocks`, and abort of the blocks that leave the view while they load.
import { LIMITS, type RowsRequest, type RowsResponse } from '@ember-lattice/protocol'
import { Block, BlockState } from './block.ts'
import { LruMap } from './lru.ts'

export interface BlockCacheOptions<Row> {
  blockSize: number
  maxBlocks: number
  /** Make the request of a block. */
  request(block: Block<Row>): RowsRequest
  fetch(request: RowsRequest, signal: AbortSignal): Promise<RowsResponse<Row>>
  /**
   * Called after each block loads. The block is stale when the rows changed during the load: its
   * answer can be older than the answers of the other blocks.
   */
  onLoad?(block: Block<Row>, response: RowsResponse<Row>): void
  /** Called after a block loads and is stale. A block in view must load again (`ensure`). */
  onStale?(): void
  /** Called when a load starts or ends, for the pending count. */
  onPending?(delta: number): void
}

export function checkBlockOptions(blockSize: number, maxBlocks: number) {
  if (!Number.isInteger(blockSize) || blockSize < 1 || blockSize > LIMITS.maxPage) {
    throw new Error(`blockSize must be an integer from 1 to ${LIMITS.maxPage}`)
  }
  if (!Number.isInteger(maxBlocks) || maxBlocks < 1) {
    throw new Error('maxBlocks must be a positive integer')
  }
}

export class BlockCache<Row> {
  readonly blocks: LruMap<number, Block<Row>>

  private options: BlockCacheOptions<Row>

  constructor(options: BlockCacheOptions<Row>) {
    this.options = options
    this.blocks = new LruMap(options.maxBlocks, (_, block) => block.abort())
  }

  get blockSize() {
    return this.options.blockSize
  }

  /** The block of a row, if the cache has it. It does not change the use order (render path). */
  blockOf(index: number): Block<Row> | undefined {
    return this.blocks.get(Math.floor(index / this.options.blockSize))
  }

  rowAt(index: number): Row | undefined {
    const block = this.blockOf(index)
    return block?.rows[index - block.start]
  }

  /**
   * Make the rows `start` to `end` (exclusive) loaded: load the missing blocks, abort the
   * blocks in flight outside the range, and evict the oldest blocks above `maxBlocks`.
   */
  ensure(start: number, end: number) {
    const wanted = this.blocksOf(start, Math.max(end, start + 1))
    for (const block of [...this.blocks.values()]) {
      if (block.busy && !wanted.has(block.index)) this.blocks.delete(block.index)
    }
    for (const index of wanted) {
      const block = this.use(index)
      if (block.state === BlockState.Idle || block.state === BlockState.Stale) this.load(block)
    }
    this.blocks.evict(wanted)
  }

  /** The indexes of the blocks that hold the rows `start` to `end` (exclusive). */
  private blocksOf(start: number, end: number) {
    const size = this.options.blockSize
    const indexes = new Set<number>()
    for (let b = Math.floor(start / size); b * size < end; b++) indexes.add(b)
    return indexes
  }

  /** The block at `index`, new or from the cache. It is the most recently used block now. */
  private use(index: number): Block<Row> {
    let block = this.blocks.get(index)
    if (block) this.blocks.touch(index)
    else {
      block = new Block<Row>(index, index * this.options.blockSize)
      this.blocks.set(index, block)
    }
    return block
  }

  load(block: Block<Row>) {
    const signal = block.begin()
    if (!signal) return
    const request = this.options.request(block)
    this.options.onPending?.(1)
    this.options
      .fetch(request, signal)
      .then(
        response => {
          if (signal.aborted) return
          block.finish(response)
          this.options.onLoad?.(block, response)
          if (block.state === BlockState.Stale) this.options.onStale?.()
        },
        (error: unknown) => {
          if (!signal.aborted) block.failWith(error)
        },
      )
      .finally(() => this.options.onPending?.(-1))
  }

  /** Mark every loaded block stale. With `purge`, drop them all. */
  refresh(purge: boolean) {
    if (purge) {
      this.blocks.clear()
      return
    }
    for (const block of this.blocks.values()) block.invalidate()
  }

  /** Load the failed blocks again. */
  retryFailed() {
    for (const block of this.blocks.values()) {
      if (block.state === BlockState.Failed) this.load(block)
    }
  }

  /** Update the rows with these ids in place. Returns the ids it found. */
  update(rows: readonly Row[], getRowId: (row: Row) => string): Set<string> {
    const byId = new Map(rows.map(row => [getRowId(row), row]))
    const found = new Set<string>()
    for (const block of this.blocks.values()) {
      let changed = false
      const next = block.rows.map(row => {
        const id = getRowId(row)
        const update = byId.get(id)
        if (!update) return row
        found.add(id)
        changed = true
        return update
      })
      if (changed) block.replaceRows(next)
    }
    return found
  }
}
