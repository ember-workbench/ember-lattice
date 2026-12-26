import { isArray, isNull, isPlainObject, isString, isUndefined } from '@sindresorhus/is'
import { LIMITS } from '../limits'

/** `fromAgGrid` throws this when the AG Grid request has no Lattice mapping, or is not well formed. */
export class AgGridTranslationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AgGridTranslationError'
  }
}

export type Rec = Record<string, unknown>
export const fail = (message: string): never => {
  throw new AgGridTranslationError(message)
}
export const get = (o: Rec, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined)
export const rec = (v: unknown, what: string): Rec =>
  isPlainObject(v) ? v : fail(`${what} must be an object`)
export const isAbsent = (v: unknown): v is null | undefined => isNull(v) || isUndefined(v)

export function arr(v: unknown, what: string): unknown[] {
  if (!isArray(v)) return fail(`${what} must be an array`)
  return v.length <= LIMITS.maxList ? v : fail(`${what} is too long`)
}
export const str = (v: unknown, what: string): string =>
  isString(v) ? v : fail(`${what} must be a string`)
