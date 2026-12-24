import { isArray, isBoolean, isNull, isNumber, isPlainObject, isString } from '@sindresorhus/is'
import { LIMITS } from '../limits'
import type { AllowList, ColumnSchema, ColumnType, IssueCode, Scalar } from '../types'
import { isDateString } from './dates'

export type Rec = Record<string, unknown>

/**
 * No string in a request can hold U+0000 (Postgres cannot store it in text) or a lone UTF-16
 * surrogate (Ruby and Python reject invalid UTF-8). With the `u` flag, `\p{Cs}` matches only a
 * lone surrogate.
 */
export const badString = (s: string) => s.includes('\u0000') || /\p{Cs}/u.test(s)
export const BAD_STRING = 'must not contain U+0000 or a lone surrogate'

/** The value of an own key. */
export const get = (o: Rec, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined)

function fitsType(input: unknown, type: ColumnType): boolean {
  switch (type) {
    case 'string':
      return isString(input)
    case 'number':
      return isNumber(input) && Number.isFinite(input)
    case 'boolean':
      return isBoolean(input)
    default:
      return isDateString(input)
  }
}

/**
 * Reads the values that each part of a request has, against the allow-list. A method that finds
 * a fault adds an issue and returns undefined.
 */
export class Reader {
  readonly issues: { path: string; code: IssueCode; message: string }[] = []
  readonly columns: Map<string, ColumnSchema>

  constructor(allowList: AllowList) {
    this.columns = new Map(allowList.map(c => [c.name, c]))
  }

  err(path: string, code: IssueCode, message: string): undefined {
    if (this.issues.length < LIMITS.maxErrors) this.issues.push({ path, code, message })
  }

  /** A plain object with only the given keys, or undefined. */
  obj(input: unknown, path: string, keys: readonly string[]): Rec | undefined {
    if (!isPlainObject(input)) return this.err(path, 'invalid', 'must be an object')
    for (const k of Object.keys(input)) {
      if (!keys.includes(k))
        this.err(path ? `${path}.${k}` : k, 'unknown_key', `unknown key "${k}"`)
    }
    return input
  }

  list(input: unknown, path: string, max: number, min = 0): unknown[] | undefined {
    if (!isArray(input)) return this.err(path, 'invalid', 'must be an array')
    if (input.length > max) return this.err(path, 'too_long', `at most ${max} items`)
    if (input.length < min) return this.err(path, 'invalid', `at least ${min} items`)
    return input
  }

  /** Reads each item of a list. Undefined when an item has a fault. */
  each<T>(items: unknown[], read: (item: unknown, i: number) => T | undefined): T[] | undefined {
    const out: T[] = []
    items.forEach((item, i) => {
      const value = read(item, i)
      if (value !== undefined) out.push(value)
    })
    return out.length === items.length ? out : undefined
  }

  str(input: unknown, path: string, max: number): string | undefined {
    if (!isString(input)) return this.err(path, 'invalid', 'must be a string')
    if (input.length > max) return this.err(path, 'too_long', `at most ${max} characters`)
    if (badString(input)) return this.err(path, 'bad_string', BAD_STRING)
    return input
  }

  column(input: unknown, path: string): ColumnSchema | undefined {
    const name = this.str(input, path, LIMITS.maxString)
    if (name === undefined) return undefined
    return this.columns.get(name) ?? this.err(path, 'unknown_column', `unknown column "${name}"`)
  }

  /** A value of the column type. */
  scalar(input: unknown, type: ColumnType, path: string): Scalar | undefined {
    if (!fitsType(input, type)) return this.err(path, 'invalid', `must be a ${type}`)
    return isString(input) ? this.str(input, path, LIMITS.maxString) : (input as Scalar)
  }

  /** A value of the column type, or null. */
  nullable(input: unknown, type: ColumnType, path: string): Scalar | null | undefined {
    return isNull(input) ? null : this.scalar(input, type, path)
  }
}
