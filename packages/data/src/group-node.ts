// One level of the server row model: its block cache, its row count and its loaded group rows.
import { cached, tracked } from '@glimmer/tracking'
import type { GroupKey, RowsResponse } from '@ember-lattice/protocol'
import { BlockState, type Block } from './block.ts'
import type { BlockCache } from './block-cache.ts'
import { CountRequest } from './count-request.ts'

/** The rows changed during the load: the answers that other blocks got after that win. */
export const isOldAnswer = (block: Block<unknown>) => block.state === BlockState.Stale

/** A group row that a block of a node loaded: its local index and its group key. */
export interface LoadedGroup {
  index: number
  key: GroupKey
}

/** One level of rows: the root, or the children of one group row. */
export class GroupNode<Row> {
  readonly route: GroupKey[]
  /** The index of the group row in the parent node. It moves when the parent loads again. */
  index: number
  readonly cache: BlockCache<Row>
  readonly countRequest = new CountRequest<Row>()
  /** The rows of the level, or null before the first block loads. */
  @tracked count: number | null = null
  /** The loaded group rows of the level, by group row ID. */
  @tracked groups = new Map<string, LoadedGroup>()
  private childrenOf: (node: GroupNode<Row>) => GroupNode<Row>[]

  constructor(
    route: GroupKey[],
    index: number,
    cache: (node: GroupNode<Row>) => BlockCache<Row>,
    childrenOf: (node: GroupNode<Row>) => GroupNode<Row>[],
  ) {
    this.route = route
    this.index = index
    this.cache = cache(this)
    this.childrenOf = childrenOf
  }

  get level() {
    return this.route.length
  }

  /** Load the rows and the count again. The old rows stay until the new rows come. */
  invalidate() {
    this.cache.refresh(false)
    this.countRequest.invalidate()
  }

  /** The same, for the blocks whose request is from before the change `asOf`. */
  invalidateBefore(asOf: number) {
    for (const block of this.cache.blocks.values()) if (block.asOf < asOf) block.invalidate()
    this.countRequest.invalidate()
  }

  /** The end of the level, when this answer tells it: `count` can be from before. */
  endOf(block: Block<Row>, response: RowsResponse<Row>): number | undefined {
    const isLast = response.rows.length < this.cache.blockSize
    return response.count ?? (isLast ? block.start + response.rows.length : undefined)
  }

  /** The count of the level after a block loaded. */
  setCount(block: Block<Row>, response: RowsResponse<Row>) {
    const end = this.endOf(block, response)
    const isOld = isOldAnswer(block)
    if (end !== undefined && !(isOld && this.countRequest.isKnown)) this.count = end
    if (response.count !== undefined && !isOld) this.countRequest.done()
  }

  /** The expanded child nodes, in index order. They come from the table expanded state. */
  @cached get children(): GroupNode<Row>[] {
    return this.childrenOf(this)
  }
}
