// The tree of the columns panel: the column groups and the leaf columns, in the column order.
import type { UiColumn } from './types.ts'

export interface TreeNode {
  column: UiColumn
  level: number
  parent: TreeNode | undefined
  children: TreeNode[]
  /** The leaf IDs under the node, in the column order. */
  leaves: string[]
}

/** The tree, with the siblings in the column order. */
export function columnTree(columns: ReadonlyArray<UiColumn>, order: string[]): TreeNode[] {
  const byOrder = (a: TreeNode, b: TreeNode) =>
    order.indexOf(a.leaves[0]!) - order.indexOf(b.leaves[0]!)
  const build = (column: UiColumn, level: number, parent?: TreeNode): TreeNode => {
    const node: TreeNode = { column, level, parent, children: [], leaves: [] }
    node.children = column.columns.map(c => build(c, level + 1, node))
    node.children.sort(byOrder)
    node.leaves = node.children.length ? node.children.flatMap(c => c.leaves) : [column.id]
    return node
  }
  return columns.map(c => build(c, 1)).sort(byOrder)
}

/** The nodes that show: the children of collapsed groups are left out. */
export function openNodes(roots: TreeNode[], collapsed: ReadonlySet<string>): TreeNode[] {
  const out: TreeNode[] = []
  const walk = (nodes: TreeNode[]) => {
    for (const n of nodes) {
      out.push(n)
      if (!collapsed.has(n.column.id)) walk(n.children)
    }
  }
  walk(roots)
  return out
}

/**
 * The column order after `node` moves before (or after) `target`. Undefined when the two have a
 * leaf in common.
 */
export function movedOrder(
  order: string[],
  node: TreeNode,
  target: TreeNode,
  after: boolean,
): string[] | undefined {
  if (target.leaves.some(id => node.leaves.includes(id))) return undefined
  const rest = order.filter(id => !node.leaves.includes(id))
  const anchor = after ? target.leaves[target.leaves.length - 1]! : target.leaves[0]!
  rest.splice(rest.indexOf(anchor) + (after ? 1 : 0), 0, ...node.leaves)
  return rest
}
