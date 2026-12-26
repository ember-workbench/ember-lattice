import type { AllowList, IssueCode, Row, RowsRequest, RowsResponse } from '../types'

/** A request and the exact response every server must give. */
export interface ResponseCase {
  name: string
  dataset: string
  request: RowsRequest
  expected: RowsResponse
}
/** A cursor walk: send `request`, then follow `cursor.next` until it is absent. Cursors are opaque. */
export interface WalkCase {
  name: string
  dataset: string
  request: RowsRequest
  pages: Row[][]
  count: number
}
/** A request the server must reject with an error that has this code. */
export interface ErrorCase {
  name: string
  dataset: string
  request: unknown
  error: IssueCode
}
export type ConformanceCase = ResponseCase | WalkCase | ErrorCase

export interface ConformanceSuite {
  version: 1
  datasets: Record<string, { columns: AllowList; rows: Row[] }>
  cases: ConformanceCase[]
}
