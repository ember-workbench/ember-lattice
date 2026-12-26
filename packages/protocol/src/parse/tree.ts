import { isArray, isNumber, isSafeInteger, isString } from '@sindresorhus/is'
import { LIMITS } from '../limits'
import {
  TREE_PATH_SEPARATOR,
  type ColumnSchema,
  type ColumnType,
  type RowsRequest,
  type Scalar,
} from '../types'
import { get, type Reader } from './reader'

/** A part that has a fault is undefined in `req`. */
const hasSummary = (req: Partial<RowsRequest>) =>
  [req.group?.by, req.aggregate].some(list => list?.length) || req.pivot !== undefined

/** Tree data: the path of row keys to the parent row. Not with group, pivot or aggregate. */
export function parseTree(
  reader: Reader,
  input: unknown,
  req: RowsRequest,
): RowsRequest['tree'] | undefined {
  const o = reader.obj(input, 'tree', ['keys'])
  if (!o) return undefined
  const all = [...reader.columns.values()]
  const key = all.find(c => c.key === true)
  const treeColumn = all.find(c => c.parent === true || c.path === true)
  if (!key || !treeColumn) {
    const message = 'tree data needs a key column and a parent or path column'
    return reader.err('tree', 'invalid', message)
  }
  if (hasSummary(req))
    return reader.err('tree', 'invalid', 'tree data cannot have group, pivot or aggregate')
  const keys = treeKeys(reader, get(o, 'keys'), key.type, treeColumn)
  return keys && { keys }
}

function treeKeys(
  reader: Reader,
  input: unknown,
  type: ColumnType,
  treeColumn: ColumnSchema,
): Scalar[] | undefined {
  if (isArray(input) && input.length > LIMITS.maxTreeDepth) {
    const message = `tree depth is at most ${LIMITS.maxTreeDepth}`
    return reader.err('tree.keys', 'too_deep', message)
  }
  const items = reader.list(input, 'tree.keys', LIMITS.maxTreeDepth)
  return (
    items &&
    reader.each(items, (k, i) => {
      const path = `tree.keys[${i}]`
      const v = reader.scalar(k, type, path)
      // A number key is an integer, so each port writes it in a path the same way.
      if (isNumber(v) && !isSafeInteger(v)) return reader.err(path, 'invalid', 'must be an integer')
      if (treeColumn.path === true && isString(v) && v.includes(TREE_PATH_SEPARATOR))
        return reader.err(path, 'invalid', `must not contain "${TREE_PATH_SEPARATOR}"`)
      return v
    })
  )
}
