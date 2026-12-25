// The input of a filter UI, before the table has the filter that it makes.
import is from '@sindresorhus/is'

/** The text of a filter value: two values with the same text are the same filter. */
const textOf = (value: unknown) =>
  JSON.stringify(value, (_key, v: unknown) => (is.bigint(v) ? `${v}n` : v))

export const sameFilter = (a: unknown, b: unknown) => a === b || textOf(a) === textOf(b)

/**
 * What the user typed, and the filter value that it made. It keeps an incomplete text (`>= `, a
 * range with one end), which the filter value does not hold. It is over when the owner of the
 * filter had the value and now has a different one: the app removed or changed the filter.
 */
export class LocalInput<T> {
  readonly input: T
  private readonly value: unknown
  private taken = false
  private over = false

  constructor(input: T, value: unknown) {
    this.input = input
    this.value = value
  }

  isOver(current: unknown): boolean {
    if (this.over) return true
    const same = sameFilter(current, this.value)
    this.taken ||= same
    // It stays over: when the app then clears its own filter, an old `>= ` must not come back.
    this.over = this.taken && !same
    return this.over
  }
}
