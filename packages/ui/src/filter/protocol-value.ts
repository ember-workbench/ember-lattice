import is from '@sindresorhus/is'

/** A `Date` value is an ISO string in the protocol. An invalid date is a blank. */
export function toProtocol(value: unknown): unknown {
  if (!is.date(value)) return value
  return Number.isNaN(value.getTime()) ? null : value.toISOString()
}
