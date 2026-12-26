import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sql } from 'kysely'
import type { AllowList } from '@ember-lattice/protocol'
import { createRowsHandler } from '../src/index'
import { pgAvailable, pgDb, type Db } from './helpers'

const columns: AllowList = [
  { name: 'id', type: 'number', sort: true },
  { name: 'at', type: 'date', sort: true },
]

// `pg` reads a timestamp into a `Date`, which has milliseconds. Postgres has microseconds.
describe.skipIf(!(await pgAvailable()))('a cursor on a Postgres timestamp', () => {
  let db: Db
  let drop: () => Promise<void>
  beforeAll(async () => {
    ;({ db, drop } = await pgDb('cursor'))
    for (const type of ['timestamptz', 'timestamp', 'date']) {
      await sql`create table ${sql.table(`t_${type}`)} (id bigint primary key, at ${sql.raw(type)})`.execute(
        db,
      )
      await sql`insert into ${sql.table(`t_${type}`)}
        select i, timestamp '2024-01-01 10:00:00.123' + i / 3 * interval '1 microsecond'
        from generate_series(1, 10) as i`.execute(db)
    }
  })
  afterAll(() => drop())

  it.each(['timestamptz', 'timestamp', 'date'])('gives each row one time: %s', async type => {
    const handler = createRowsHandler({
      db,
      table: `t_${type}`,
      columns,
      key: 'id',
      dialect: 'postgres',
    })
    for (const dir of ['asc', 'desc'] as const) {
      const ids: number[] = []
      let after: string | undefined
      let before: string | undefined
      for (let page = 0; page < 10; page++) {
        const range = after === undefined ? { limit: 3 } : { after, limit: 3 }
        const res = await handler({
          v: 1,
          range,
          sort: [{ column: 'at', dir }],
          filter: null,
          group: { by: [], keys: [] },
          aggregate: [],
        })
        ids.push(...res.rows.map(r => Number(r['id'])))
        before = res.cursor?.prev ?? before
        after = res.cursor?.next
        if (after === undefined) break
      }
      expect([...ids].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
      const back = await handler({
        v: 1,
        range: { before, limit: 3 },
        sort: [{ column: 'at', dir }],
        filter: null,
        group: { by: [], keys: [] },
        aggregate: [],
      })
      expect(back.rows.map(r => Number(r['id']))).toEqual(ids.slice(6, 9))
    }
  })
})
