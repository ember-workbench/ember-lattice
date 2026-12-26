// Tree data (ADR 0022): the SQL of one level.
import { sql } from 'kysely'
import { TREE_PATH_SEPARATOR, type AllowList, type Scalar } from '@ember-lattice/protocol'
import { and, id, type Columns, type Sql } from './columns'

/** The alias of the outer table of a tree level. */
export const OUTER = sql.id('$to')
const INNER = sql.id('$tc')

export interface TreeLevel {
  /** Keeps the rows of the level. */
  level: Sql
  /**
   * The correlated count of the child rows that match `match` (the filter and the search). Its
   * unqualified names refer to the inner table.
   */
  children(match: Sql): Sql
}

export interface TreeTable {
  columns: Columns
  table: Sql
  key: string
  /** The parent column or the path column. */
  column: AllowList[number]
}

export function treeLevel(tree: TreeTable, keys: Scalar[]): TreeLevel {
  return tree.column.parent === true ? parentLevel(tree, keys) : pathLevel(tree, keys)
}

const childCount = (table: Sql, match: Sql, isChild: Sql) =>
  sql`(select count(*) from ${table} as ${INNER} where ${and([match, isChild])})`

/**
 * A parent column needs each key to be a child of the key before it: flat `exists` tests, one for
 * each key, with no recursion.
 */
function parentLevel({ columns, table, key, column }: TreeTable, keys: Scalar[]): TreeLevel {
  const parent = id(column.name)
  const is = (e: Sql, v: Scalar | null): Sql =>
    v === null ? sql`${e} is null` : sql`${e} = ${columns.param(v)}`
  const chain = keys.map(
    (k, i) =>
      sql`exists (select 1 from ${table} as ${INNER} where ${is(sql`${INNER}.${id(key)}`, k)} and ${is(sql`${INNER}.${parent}`, keys[i - 1] ?? null)})`,
  )
  return {
    level: and([...chain, is(parent, keys.at(-1) ?? null)]),
    children: match => childCount(table, match, sql`${INNER}.${parent} = ${OUTER}.${id(key)}`),
  }
}

function pathLevel({ columns, table, key, column }: TreeTable, keys: Scalar[]): TreeLevel {
  const { mysql } = columns
  const path = id(column.name)
  const outerKey = sql`${OUTER}.${id(key)}`
  const prefix = keys.map(k => `${String(k)}${TREE_PATH_SEPARATOR}`).join('')
  const keyText = mysql ? sql`cast(${outerKey} as char)` : sql`cast(${outerKey} as text)`
  const childPath = mysql ? sql`concat(${prefix}, ${keyText})` : sql`(${prefix} || ${keyText})`
  return {
    level: sql`${path} = ${prefix.slice(0, -1)}`,
    children: match => childCount(table, match, sql`${INNER}.${path} = ${childPath}`),
  }
}
