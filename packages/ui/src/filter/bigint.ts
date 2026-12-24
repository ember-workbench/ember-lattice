// The row test of a BigInt column: the protocol has no `bigint`, so the UI compares the values.
import is from '@sindresorhus/is'
import { compareBigInt, toBigInt } from '@ember-lattice/core'
import type { FilterLeaf } from '@ember-lattice/protocol'

const isBlank = (v: unknown) => v === undefined || v === null || v === ''

/** The ops with one operand, on the result of the comparison. */
const COMPARE = new Map<string, (c: number) => boolean>([
  ['eq', c => c === 0],
  ['ne', c => c !== 0],
  ['lt', c => c < 0],
  ['lte', c => c <= 0],
  ['gt', c => c > 0],
  ['gte', c => c >= 0],
])

/** `NaN` when the operand is not an integer: only `ne` passes. */
function compareWith(value: bigint, operand: unknown): number {
  const o = toBigInt(operand)
  return o === undefined ? NaN : compareBigInt(value, o)
}

/** True when a BigInt value passes a leaf. Values that are not integers never match. */
export function bigintMatches(leaf: FilterLeaf, value: unknown): boolean {
  if (leaf.op === 'blank') return isBlank(value)
  if (leaf.op === 'notBlank') return !isBlank(value)
  const v = toBigInt(value)
  if (v === undefined) return false
  const operand: unknown = 'value' in leaf ? leaf.value : undefined
  const compare = COMPARE.get(leaf.op)
  return compare
    ? compare(compareWith(v, operand))
    : listMatches(leaf.op, v, is.array(operand) ? operand : [])
}

function listMatches(op: string, value: bigint, operands: unknown[]): boolean {
  switch (op) {
    case 'between':
    case 'inRange':
      return compareWith(value, operands[0]) >= 0 && compareWith(value, operands[1]) <= 0
    case 'in':
    case 'notIn':
      return operands.some(o => compareWith(value, o) === 0) === (op === 'in')
    default:
      return false
  }
}
