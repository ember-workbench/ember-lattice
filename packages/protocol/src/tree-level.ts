import { cell, sameKey, type Value } from './compare'
import { TREE_PATH_SEPARATOR, type AllowList, type Row, type Scalar } from './types'

/** One level of tree data. `childCounts` counts the children of each row of the level in the given rows. */
export interface TreeLevel {
  inLevel: (row: Row) => boolean
  childCounts: (matched: Row[]) => (row: Row) => number
}

/**
 * Tree data. A parent column: the level is the rows whose parent is the last key, when each key is
 * a child of the key before it (the first key is a root). A path column: the level is the rows
 * whose path is the keys joined with `TREE_PATH_SEPARATOR`.
 */
export function treeLevel(keys: Scalar[], rows: readonly Row[], allowList: AllowList): TreeLevel {
  const key = allowList.find(c => c.key === true)!
  const parent = allowList.find(c => c.parent === true)
  if (!parent) return pathLevel(keys, key.name, allowList.find(c => c.path === true)!.name)

  const same = (a: Value, b: Value) => sameKey(a, b, key.type)
  const parentOf = (row: Row) => cell(row, parent.name)
  const last = keys.length ? keys[keys.length - 1]! : null
  // The chain reads every row of the table: the filter does not apply to the ancestors.
  const chain = keys.every((k, i) =>
    rows.some(r => same(cell(r, key.name), k) && same(parentOf(r), i ? keys[i - 1]! : null)),
  )
  return {
    inLevel: row => chain && same(parentOf(row), last),
    childCounts: matched => row =>
      matched.filter(c => same(parentOf(c), cell(row, key.name))).length,
  }
}

function pathLevel(keys: Scalar[], key: string, path: string): TreeLevel {
  const prefix = keys.map(k => `${String(k)}${TREE_PATH_SEPARATOR}`).join('')
  return {
    inLevel: row => cell(row, path) === prefix.slice(0, -1),
    childCounts: matched => row =>
      matched.filter(c => cell(c, path) === `${prefix}${String(cell(row, key))}`).length,
  }
}
