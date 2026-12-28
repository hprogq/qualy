import { Clock, Duration, Effect, Layer, Schedule } from 'effect'
import type { Orm } from '@qualy/plugin-database/server'
import { sql } from 'kysely'
import { db } from './db.ts'

// What models were asked for the library and what they answered, kept for
// three years and then dropped (assessment-design §32.130 ③).

const YEARS = 3
const AT_ONCE = 1_000

export const keepExchange = (row: {
  readonly tenantId: string
  readonly subject: string
  readonly callId: string
  readonly step: string
  readonly prompt: string
  readonly asked: string
  readonly pictures: readonly string[]
  readonly answered: string
  readonly at: Date
}) =>
  db.query((k) =>
    k
      .insertInto('CharterExchange')
      .values({ ...row, pictures: sql<string[]>`${[...row.pictures]}::text[]` })
      .execute(),
  )

/** the moment before which nothing is kept, as of `now` */
export const keptSince = (now: number): Date => {
  const since = new Date(now)
  since.setUTCFullYear(since.getUTCFullYear() - YEARS)
  return since
}

/** drops what is older, a little at a time: safe to stop halfway and to begin again */
export const dropExpired = Effect.fn('Library.dropExpired')(function* () {
  const since = keptSince(yield* Clock.currentTimeMillis)
  let dropped = 0
  for (;;) {
    const gone = yield* db.query((k) =>
      k
        .deleteFrom('CharterExchange')
        .where(
          'id',
          'in',
          k.selectFrom('CharterExchange').select('id').where('at', '<', since).limit(AT_ONCE),
        )
        .executeTakeFirst(),
    )
    const many = Number(gone.numDeletedRows)
    dropped += many
    if (many < AT_ONCE) return dropped
  }
})

export const keepingLayer: Layer.Layer<never, never, Orm> = Layer.effectDiscard(
  dropExpired().pipe(
    Effect.tap((dropped) =>
      dropped > 0
        ? Effect.logInfo(`dropped ${String(dropped)} expired exchanges of the library`)
        : Effect.void,
    ),
    Effect.catchCause((cause) => Effect.logWarning('dropping expired exchanges failed', cause)),
    Effect.repeat(Schedule.spaced(Duration.hours(24))),
    Effect.forkScoped,
  ),
)
