// The handle of a LatticeList (ADR 0030): a program scrolls the list to an item with it. Make it
// with `LatticeList.handle()`, give it to `@handle`, and keep it while the list shows.

/** Where an item goes in the view. `auto`: the least scroll that shows the item. */
export type ListScrollAlign = 'start' | 'center' | 'end' | 'auto'

export interface ListScrollOptions {
  /** Where the item goes in the view. Default: `start`. */
  align?: ListScrollAlign
  /** `auto` (default): one jump. `smooth`: the browser animates the scroll. */
  behavior?: 'auto' | 'smooth'
}

/** What `@onUserScroll` gets when a scroll of the user starts and when it ends. */
export interface ListUserScroll {
  /** True when the scroll starts, false when it ends. */
  scrolling: boolean
  /** The ID of the first item in the view: the first item whose box ends below its top. */
  firstId: string | undefined
  /** The index of that item, or -1 in an empty list. */
  firstIndex: number
}

/** The part of `LatticeList` that the handle uses. */
export interface ListHandleTarget {
  scrollToItem(id: string, options: ListScrollOptions): boolean
  readonly isUserScrolling: boolean
}

export class ListHandle {
  private list: ListHandleTarget | null = null
  private pending: { id: string; options: ListScrollOptions } | null = null

  /**
   * True while the user scrolls the list: from the first scroll event of the user until the
   * scroll ends. A scroll of the handle, and a correction of the list, are not the user's.
   */
  get isUserScrolling(): boolean {
    return this.list?.isUserScrolling ?? false
  }

  /**
   * Scrolls the item with this ID into the view. The list corrects the scroll while it measures
   * the items on the way, until the item stays at its place. A scroll of the user stops it.
   * False: the list does not have the item. Before the list renders, the handle keeps the last
   * call, and the list makes it when it renders.
   */
  scrollToItem(id: string, options: ListScrollOptions = {}): boolean {
    if (this.list) return this.list.scrollToItem(id, options)
    this.pending = { id, options }
    return true
  }

  /** The list calls this when it renders. The returned function detaches it. */
  attach(list: ListHandleTarget): () => void {
    this.list = list
    const pending = this.pending
    this.pending = null
    if (pending) list.scrollToItem(pending.id, pending.options)
    return () => {
      if (this.list === list) this.list = null
    }
  }
}
