import { isBoolean, isNull } from '@sindresorhus/is'
import { LIMITS } from './limits'
import { parseAggregates } from './parse/aggregates'
import { FilterParser } from './parse/filter'
import { parseRange } from './parse/range'
import { get, Reader, type Rec } from './parse/reader'
import { parseTree } from './parse/tree'
import type { AllowList, ParseResult, RowsRequest, SortItem } from './types'

export { aggregateFitsType, aggregateKey, RESERVED_NAMES } from './parse/aggregates'
export { isDateString, ISO_DATE } from './parse/dates'
export { opFitsType } from './parse/filter'

const REQUEST_KEYS = [
  'v',
  'range',
  'sort',
  'filter',
  'search',
  'group',
  'aggregate',
  'pivot',
  'columns',
  'count',
  'tree',
]

/**
 * Validate a request against the server allow-list. This is the trust boundary of every server.
 * It never throws. On success it returns a fresh copy that holds only known keys.
 */
export function parseRowsRequest(input: unknown, allowList: AllowList): ParseResult<RowsRequest> {
  const reader = new Reader(allowList)
  const hasKey = allowList.some(c => c.key === true)
  const value = new Parser(reader, hasKey).request(input)
  return reader.issues.length === 0 && value
    ? { ok: true, value }
    : { ok: false, errors: reader.issues }
}

class Parser {
  constructor(
    private readonly reader: Reader,
    private readonly hasKey: boolean,
  ) {}

  request(input: unknown): RowsRequest | undefined {
    const o = this.reader.obj(input, '', REQUEST_KEYS)
    if (!o) return undefined
    if (get(o, 'v') !== 1) this.reader.err('v', 'invalid', 'must be 1')

    const range = parseRange(this.reader, get(o, 'range'), this.hasKey)
    const sort = this.sort(get(o, 'sort'))
    const filter = this.filter(get(o, 'filter'))
    const group = this.group(get(o, 'group'))
    const taken = group?.by ?? []
    const aggregate = parseAggregates(this.reader, get(o, 'aggregate'), 'aggregate', taken)
    const complete = [range, sort, filter, group, aggregate].every(part => part !== undefined)

    // `optional` reads the parts that are there. A request with a part that is undefined has an
    // issue, and its value goes no further.
    const out = { v: 1, range, sort, filter: filter ?? null, group, aggregate } as RowsRequest
    this.optional(o, out)
    return complete ? out : undefined
  }

  private optional(o: Rec, out: RowsRequest) {
    const read = <K extends 'search' | 'pivot' | 'columns' | 'count' | 'tree'>(
      key: K,
      parse: (input: unknown) => RowsRequest[K],
    ) => {
      if (!Object.hasOwn(o, key)) return
      const value = parse(o[key])
      if (value !== undefined) out[key] = value
    }
    read('search', input => this.reader.str(input, 'search', LIMITS.maxSearch))
    read('pivot', input => this.pivot(input))
    read('columns', input => this.columns(input))
    read('count', input =>
      isBoolean(input) ? input : this.reader.err('count', 'invalid', 'must be a boolean'),
    )
    read('tree', input => parseTree(this.reader, input, out))
  }

  private filter(input: unknown): RowsRequest['filter'] | undefined {
    return isNull(input) ? null : new FilterParser(this.reader).node(input, 'filter', 1)
  }

  private columns(input: unknown): string[] | undefined {
    const items = this.reader.list(input, 'columns', LIMITS.maxList)
    return items && this.reader.each(items, (c, i) => this.reader.column(c, `columns[${i}]`)?.name)
  }

  private sort(input: unknown): SortItem[] | undefined {
    const items = this.reader.list(input, 'sort', LIMITS.maxSort)
    return items && this.reader.each(items, (item, i) => this.sortItem(item, `sort[${i}]`))
  }

  private sortItem(input: unknown, path: string): SortItem | undefined {
    const o = this.reader.obj(input, path, ['column', 'dir', 'nulls'])
    if (!o) return undefined
    const col = this.reader.column(get(o, 'column'), `${path}.column`)
    if (col && col.sort !== true)
      this.reader.err(`${path}.column`, 'not_sortable', `cannot sort by "${col.name}"`)
    const dir = this.word(get(o, 'dir'), ['asc', 'desc'], `${path}.dir`)
    const nulls = Object.hasOwn(o, 'nulls')
      ? this.word(o['nulls'], ['first', 'last'], `${path}.nulls`)
      : undefined
    return col && dir && { column: col.name, dir, ...(nulls && { nulls }) }
  }

  /** One of two words. */
  private word<T extends string>(input: unknown, words: [T, T], path: string): T | undefined {
    return (
      words.find(w => w === input) ??
      this.reader.err(path, 'invalid', `must be "${words[0]}" or "${words[1]}"`)
    )
  }

  private group(input: unknown): RowsRequest['group'] | undefined {
    const o = this.reader.obj(input, 'group', ['by', 'keys'])
    if (!o) return undefined
    const by = this.groupColumns(get(o, 'by'), 'group.by')
    const items = this.reader.list(get(o, 'keys'), 'group.keys', LIMITS.maxGroupBy)
    if (!by || !items) return undefined
    if (items.length > by.length) {
      const message = 'keys.length must be at most by.length'
      return this.reader.err('group.keys', 'too_many_keys', message)
    }
    const keys = this.reader.each(items, (k, i) =>
      this.reader.nullable(k, this.reader.columns.get(by[i]!)!.type, `group.keys[${i}]`),
    )
    return keys && { by, keys }
  }

  private groupColumns(input: unknown, path: string): string[] | undefined {
    const items = this.reader.list(input, path, LIMITS.maxGroupBy)
    return (
      items &&
      this.reader.each(items, (item, i) => {
        const col = this.reader.column(item, `${path}[${i}]`)
        if (col && col.group !== true)
          return this.reader.err(`${path}[${i}]`, 'not_groupable', `cannot group by "${col.name}"`)
        return col?.name
      })
    )
  }

  private pivot(input: unknown): RowsRequest['pivot'] | undefined {
    const o = this.reader.obj(input, 'pivot', ['by', 'values'])
    if (!o) return undefined
    const by = this.groupColumns(get(o, 'by'), 'pivot.by')
    const values = parseAggregates(this.reader, get(o, 'values'), 'pivot.values', [])
    return by && values ? { by, values } : undefined
  }
}
