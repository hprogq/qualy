// Two writes at once, told apart by the locks they wait for: what a suite
// about a race needs to know is that the second one really had to wait.

import { transaction } from '@qualy/plugin-database/server'
import type { createTestContext } from '@qualy/plugin-database/testkit'
import { Deferred, Effect } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import { expect } from 'vitest'
import { ok, run, type LibraryServices } from './library.ts'

type Database = Awaited<ReturnType<typeof createTestContext>>
type Work<A = unknown, E = unknown> = Effect.Effect<A, E, LibraryServices>

/**
 * Takes its locks in a transaction of its own and keeps them until it is let
 * go. `last` is what it does right before it commits.
 */
export const holding = async <A, E>(db: Database, take: Work<A, E>, last: Work = Effect.void) => {
  const entered = Deferred.makeUnsafe<void>()
  const gate = Deferred.makeUnsafe<void>()
  const done = run(
    db.url,
    transaction(
      Effect.gen(function* () {
        const taken = yield* take
        yield* Deferred.succeed(entered, undefined)
        yield* Deferred.await(gate)
        yield* last
        return taken
      }),
    ),
  )
  await Promise.race([
    Effect.runPromise(Deferred.await(entered)),
    done.then((exit) => {
      ok(exit)
      throw new Error('it ended before it held anything')
    }),
  ])
  return async (): Promise<A> => {
    Effect.runSync(Deferred.succeed(gate, undefined))
    return ok(await done)
  }
}

/** until a statement that starts like this is waiting for a lock */
export const untilWaiting = (db: Database, statement = '') =>
  expect
    .poll(
      async () =>
        (
          await db.query(
            `select 1 from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock' and query like $1`,
            [`${statement}%`],
          )
        ).rows.length,
      { timeout: 5_000 },
    )
    .toBeGreaterThan(0)

/** what becomes of a write that had to wait for these locks while this changed */
export const queuedBehind = async <A, E>(
  db: Database,
  take: Work,
  change: Work,
  write: Work<A, E>,
) => {
  const release = await holding(db, take, change)
  const writing = run(db.url, write)
  try {
    await untilWaiting(db)
  } finally {
    await release()
  }
  return writing
}

/** the lock whoever changes roles and placements takes */
export const lockTenant = (tenantId: string) =>
  runSql(sql`select id from tenants where id = ${tenantId} for update`)
