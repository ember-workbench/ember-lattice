import type { ProtocolIssue } from './types'

/**
 * `evaluate` throws this when the request fails `parseRowsRequest`, the cursor is bad, or the scope
 * has more distinct pivot values than `LIMITS.maxPivotValues`.
 */
export class ProtocolValidationError extends Error {
  constructor(readonly errors: ProtocolIssue[]) {
    super(errors.map(e => `${e.path}: ${e.code}: ${e.message}`).join('; '))
    this.name = 'ProtocolValidationError'
  }
}
