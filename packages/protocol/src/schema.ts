import { LIMITS } from './limits'
import { AGGREGATE_FNS } from './types'

/**
 * JSON Schema (draft 2020-12) for each message. The schemas check structure only. They cannot
 * check the allow-list, the filter depth and node count, `start <= end`, or duplicate output
 * keys, so a server must always call `parseRowsRequest`. The limits come from `LIMITS`.
 */
const DRAFT = 'https://json-schema.org/draft/2020-12/schema'
const ID = 'https://ember-workbench.dev/lattice/schema/v1/'

/** No U+0000: Postgres cannot store it. */
const NO_NUL = '^[^\\u0000]*$'
const str = (max: number) => ({ type: 'string', maxLength: max, pattern: NO_NUL })
const scalar = { anyOf: [str(LIMITS.maxString), { type: 'number' }, { type: 'boolean' }] }
const groupKey = { anyOf: [...scalar.anyOf, { type: 'null' }] }
const columnName = { type: 'string', minLength: 1, maxLength: LIMITS.maxString, pattern: NO_NUL }
const column = { $ref: '#/$defs/columnName' }
const obj = (properties: Record<string, unknown>, required: string[]) => ({
  type: 'object',
  additionalProperties: false,
  required,
  properties,
})
const list = (items: unknown, max: number, min = 0) => ({
  type: 'array',
  items,
  maxItems: max,
  ...(min ? { minItems: min } : {}),
})

const aggregate = obj(
  {
    column,
    fn: { enum: [...AGGREGATE_FNS] },
    as: {
      type: 'string',
      pattern: '^[A-Za-z_][A-Za-z0-9_]*$',
      maxLength: 64,
      not: { enum: ['__proto__', 'constructor', 'prototype'] },
    },
  },
  ['column', 'fn'],
)

const filterNode = {
  oneOf: [
    obj(
      {
        op: { enum: ['and', 'or'] },
        nodes: list({ $ref: '#/$defs/filterNode' }, LIMITS.maxList, 1),
      },
      ['op', 'nodes'],
    ),
    obj({ op: { const: 'not' }, node: { $ref: '#/$defs/filterNode' } }, ['op', 'node']),
    obj(
      {
        column,
        op: { enum: ['eq', 'ne', 'lt', 'lte', 'gt', 'gte', 'contains', 'startsWith', 'endsWith'] },
        value: { $ref: '#/$defs/scalar' },
      },
      ['column', 'op', 'value'],
    ),
    obj(
      {
        column,
        op: { enum: ['in', 'notIn'] },
        value: list({ $ref: '#/$defs/scalar' }, LIMITS.maxList, 1),
      },
      ['column', 'op', 'value'],
    ),
    obj(
      {
        column,
        op: { enum: ['between', 'inRange'] },
        value: list({ $ref: '#/$defs/scalar' }, 2, 2),
      },
      ['column', 'op', 'value'],
    ),
    obj({ column, op: { enum: ['blank', 'notBlank'] } }, ['column', 'op']),
  ],
}

const page = { type: 'integer', minimum: 1, maximum: LIMITS.maxPage }
const cursor = str(LIMITS.maxCursor)

export const rowsRequestSchema = {
  $schema: DRAFT,
  $id: `${ID}rows-request.json`,
  title: 'Lattice RowsRequest v1',
  ...obj(
    {
      v: { const: 1 },
      range: {
        oneOf: [
          obj({ start: { type: 'integer', minimum: 0 }, end: { type: 'integer', minimum: 0 } }, [
            'start',
            'end',
          ]),
          {
            ...obj({ after: cursor, before: cursor, limit: page }, ['limit']),
            not: { required: ['after', 'before'] },
          },
        ],
      },
      sort: list(
        obj({ column, dir: { enum: ['asc', 'desc'] }, nulls: { enum: ['first', 'last'] } }, [
          'column',
          'dir',
        ]),
        LIMITS.maxSort,
      ),
      filter: { anyOf: [{ type: 'null' }, { $ref: '#/$defs/filterNode' }] },
      search: str(LIMITS.maxSearch),
      group: obj(
        {
          by: list(column, LIMITS.maxGroupBy),
          keys: list({ $ref: '#/$defs/groupKey' }, LIMITS.maxGroupBy),
        },
        ['by', 'keys'],
      ),
      aggregate: list({ $ref: '#/$defs/aggregate' }, LIMITS.maxList),
      pivot: obj(
        {
          by: list(column, LIMITS.maxGroupBy),
          values: list({ $ref: '#/$defs/aggregate' }, LIMITS.maxList),
        },
        ['by', 'values'],
      ),
      columns: list(column, LIMITS.maxList),
      count: { type: 'boolean' },
      tree: obj({ keys: list({ $ref: '#/$defs/scalar' }, LIMITS.maxTreeDepth) }, ['keys']),
    },
    ['v', 'range', 'sort', 'filter', 'group', 'aggregate'],
  ),
  $defs: { columnName, scalar, groupKey, aggregate, filterNode },
}

const rowObject = { type: 'object' }

export const rowsResponseSchema = {
  $schema: DRAFT,
  $id: `${ID}rows-response.json`,
  title: 'Lattice RowsResponse v1',
  ...obj(
    {
      rows: { type: 'array', items: rowObject },
      count: { type: 'integer', minimum: 0 },
      cursor: obj({ next: { type: 'string' }, prev: { type: 'string' } }, []),
      pivotColumns: {
        type: 'array',
        items: obj(
          {
            field: { type: 'string' },
            keys: { type: 'array', items: groupKey },
            value: { type: 'string' },
          },
          ['field', 'keys', 'value'],
        ),
      },
      total: rowObject,
    },
    ['rows'],
  ),
}

const route = { type: 'array', items: groupKey }

const transaction = obj(
  {
    v: { const: 1 },
    route,
    add: { type: 'array', items: rowObject },
    addIndex: { type: 'integer', minimum: 0 },
    update: { type: 'array', items: rowObject },
    remove: { type: 'array', items: { type: 'string' } },
  },
  ['v'],
)

export const transactionSchema = {
  $schema: DRAFT,
  $id: `${ID}transaction.json`,
  title: 'Lattice Transaction v1',
  ...transaction,
}

export const rowOpSchema = {
  $schema: DRAFT,
  $id: `${ID}row-op.json`,
  title: 'Lattice RowOp v1',
  oneOf: [
    obj({ type: { const: 'add' }, row: rowObject, route, index: { type: 'integer', minimum: 0 } }, [
      'type',
      'row',
    ]),
    obj({ type: { const: 'update' }, id: { type: 'string' }, changes: rowObject }, [
      'type',
      'id',
      'changes',
    ]),
    obj({ type: { const: 'remove' }, id: { type: 'string' } }, ['type', 'id']),
  ],
}

export const mutateResultSchema = {
  $schema: DRAFT,
  $id: `${ID}mutate-result.json`,
  title: 'Lattice MutateResult v1',
  ...obj(
    {
      results: {
        type: 'array',
        items: {
          oneOf: [
            obj({ status: { const: 'ok' }, id: { type: 'string' }, row: rowObject }, [
              'status',
              'id',
            ]),
            obj(
              { status: { const: 'error' }, id: { type: 'string' }, message: { type: 'string' } },
              ['status', 'message'],
            ),
          ],
        },
      },
      transaction: { $ref: '#/$defs/transaction' },
    },
    ['results'],
  ),
  $defs: { transaction },
}
