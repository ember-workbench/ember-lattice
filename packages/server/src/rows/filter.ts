// The SQL of a filter tree and of the quick search.
import { isString } from '@sindresorhus/is'
import { sql } from 'kysely'
import type { FilterLeaf, FilterNode, Scalar } from '@ember-lattice/protocol'
import { and, comma, id, or, type Columns, type Sql, type Value } from './columns'

type ValueLeaf = Extract<FilterLeaf, { value: unknown }>
type ListLeaf = Extract<FilterLeaf, { op: 'in' | 'notIn' }>
type RangeLeaf = Extract<FilterLeaf, { op: 'between' | 'inRange' }>
type ScalarLeaf = Exclude<ValueLeaf, ListLeaf | RangeLeaf>
type LikeOp = 'contains' | 'startsWith' | 'endsWith'
type LikeLeaf = ScalarLeaf & { op: LikeOp }
type CompareLeaf = ScalarLeaf & { op: Exclude<ScalarLeaf['op'], LikeOp> }

const isLike = (node: FilterLeaf): node is LikeLeaf =>
  node.op === 'contains' || node.op === 'startsWith' || node.op === 'endsWith'
const isList = (node: FilterLeaf): node is ListLeaf => node.op === 'in' || node.op === 'notIn'
const isRange = (node: FilterLeaf): node is RangeLeaf =>
  node.op === 'between' || node.op === 'inRange'

const escapeLike = (v: Scalar) =>
  String(v)
    .toLowerCase()
    .replace(/[\\%_]/g, '\\$&')

const OPERATORS: Record<CompareLeaf['op'], Sql> = {
  eq: sql`=`,
  ne: sql`<>`,
  lt: sql`<`,
  lte: sql`<=`,
  gt: sql`>`,
  gte: sql`>=`,
}

export class Filter {
  constructor(private readonly columns: Columns) {}

  where(node: FilterNode): Sql {
    if (node.op === 'and') return and(node.nodes.map(n => this.where(n)))
    if (node.op === 'or') return or(node.nodes.map(n => this.where(n)))
    if (node.op === 'not') return sql`not ${this.where(node.node)}`
    return this.leaf(node)
  }

  /** The value equals `v`, or both are null. Group keys and pivot keys. */
  same(column: string, v: Value): Sql {
    return v === null ? sql`${id(column)} is null` : this.leaf({ column, op: 'eq', value: v })
  }

  /** The text is in one of the columns. */
  search(columns: string[], text: string): Sql {
    const pattern = sql`${`%${escapeLike(text)}%`}`
    return or(columns.map(c => this.like(c, pattern)))
  }

  private like(column: string, pattern: Sql): Sql {
    return this.columns.mysql
      ? sql`lower(${id(column)}) like ${pattern}`
      : sql`lower(${id(column)}) like ${pattern} escape '\\'`
  }

  private leaf(node: FilterLeaf): Sql {
    if (!('value' in node)) {
      const blank = this.blank(node.column)
      return node.op === 'blank' ? blank : sql`not ${blank}`
    }
    if (isLike(node)) return this.likeLeaf(node)
    // TypeScript does not take the like ops out of a union in one member.
    return this.valueLeaf(node as ListLeaf | RangeLeaf | CompareLeaf)
  }

  private blank(column: string): Sql {
    return this.columns.type(column) === 'string'
      ? sql`(${id(column)} is null or ${id(column)} = '')`
      : sql`(${id(column)} is null)`
  }

  private likeLeaf({ column, op, value }: LikeLeaf): Sql {
    const start = op === 'startsWith' ? '' : '%'
    const end = op === 'endsWith' ? '' : '%'
    return this.like(column, sql`${`${start}${escapeLike(value)}${end}`}`)
  }

  private valueLeaf(node: ListLeaf | RangeLeaf | CompareLeaf): Sql {
    const { column } = node
    const isDate = this.columns.type(column) === 'date'
    const lhs = isDate ? this.columns.dateExpr(id(column)) : this.columns.ord(column)
    const param = (v: Scalar): Sql =>
      isDate && isString(v) ? this.columns.dateParam(v) : this.columns.param(v)
    if (isList(node)) {
      const list = comma(node.value.map(param))
      return node.op === 'in' ? sql`${lhs} in (${list})` : sql`${lhs} not in (${list})`
    }
    if (isRange(node)) {
      const [from, to] = [param(node.value[0]), param(node.value[1])]
      return node.op === 'between'
        ? sql`(${lhs} between ${from} and ${to})`
        : sql`(${lhs} >= ${from} and ${lhs} < ${to})`
    }
    return sql`${lhs} ${OPERATORS[node.op]} ${param(node.value)}`
  }
}
