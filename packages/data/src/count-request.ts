import type { Block } from './block.ts'

/**
 * Tells which block asks for the row count. The first block always asks. After rows come or go,
 * the count is not known to be correct, so the next block that loads asks too: the first block
 * can be out of view.
 */
export class CountRequest<Row> {
  private stale = true
  private asked: Block<Row> | null = null

  /** True when the request of `block`, which loads now, must ask for the count. */
  wants(block: Block<Row>): boolean {
    // A block that asks again after a failure is busy itself.
    const isAsking = this.asked !== block && this.asked?.busy
    if (block.index !== 0 && (!this.stale || isAsking)) return false
    this.asked = block
    return true
  }

  /** True when the count came after the last change of the rows. */
  get isKnown() {
    return !this.stale
  }

  /** The count came. */
  done() {
    this.stale = false
  }

  /** The rows changed. */
  invalidate() {
    this.stale = true
    this.asked = null
  }
}
