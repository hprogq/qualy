import { Clock, Effect, Layer, Schedule } from 'effect'
import { sql } from 'kysely'
import { Db } from '@qualy/plugin-database/plugin'
import { transaction, type Orm } from '@qualy/plugin-database/server'
import { entities } from '../db/entities.ts'

// The records of the pipeline that drafted questions and formulas before
// there was an assistant, until they have run out.
//
// Nothing makes a new one. What nobody adopted goes thirty days after its run
// ended, with the rules and the source that run was sent. Which draft became
// which question stays: it is what a question can be traced back to.

const db = Db.scope([...entities] as const)

const KEPT_DAYS = 30
const BATCH = 100

const daysAfter = (instant: string) =>
  sql<Date>`${sql.raw(instant)} + make_interval(days => ${KEPT_DAYS})`

/**
 * Ends what no worker will ever take again. It counts from when it was asked
 * for, so none of it outlives the thirty days after models were turned off,
 * whenever that was.
 */
const cancelWaiting = (now: Date) =>
  db.query((k) =>
    k
      .updateTable('AssistRun')
      .set({
        status: 'cancelled',
        errorCode: 'feature-retired',
        finishedAt: now,
        expiresAt: daysAfter('created_at'),
        leaseOwner: null,
        leaseExpiresAt: null,
      })
      .where('status', 'in', ['queued', 'running'])
      .execute(),
  )

/**
 * Gives an expiry to the runs that ended without one. A run on questions gets
 * it only while its input is there: one without was visited before, and is
 * kept for what was adopted from it.
 */
const expireEnded = db.query((k) =>
  k
    .updateTable('AssistRun')
    .set({ expiresAt: daysAfter('coalesce(finished_at, created_at)') })
    .where('status', 'not in', ['queued', 'running'])
    .where('expiresAt', 'is', null)
    .where((eb) =>
      eb.or([
        eb('functionId', 'is not', null),
        eb.exists(
          eb
            .selectFrom('AssistInput as i')
            .select(sql<number>`1`.as('one'))
            .whereRef('i.runId', '=', 'AssistRun.id'),
        ),
      ]),
    )
    .execute(),
)

/**
 * One batch of what has expired, and how many runs that was. A run something
 * was adopted from keeps those candidates and loses its expiry, so that it is
 * not visited again. What a formula became is in the formula's own history.
 */
const purgeBatch = (now: Date) =>
  transaction(
    Effect.gen(function* () {
      const expired = yield* db.query((k) =>
        k
          .selectFrom('AssistRun')
          .select('id')
          .where('expiresAt', '<', now)
          .orderBy('expiresAt')
          .orderBy('id')
          .limit(BATCH)
          .execute(),
      )
      const runs = expired.map(({ id }) => id)
      if (runs.length === 0) return 0
      yield* db.query((k) => k.deleteFrom('AssistInput').where('runId', 'in', runs).execute())
      yield* db.query((k) => k.deleteFrom('AssistRunStep').where('runId', 'in', runs).execute())
      yield* db.query((k) =>
        k.deleteFrom('AssistFormulaRound').where('runId', 'in', runs).execute(),
      )
      const dropped = yield* db.query((k) =>
        k
          .deleteFrom('AssistCandidate')
          .where('runId', 'in', runs)
          .where((eb) =>
            eb.not(
              eb.exists(
                eb
                  .selectFrom('AssistAdoption as a')
                  .select(sql<number>`1`.as('one'))
                  .whereRef('a.candidateId', '=', 'AssistCandidate.id'),
              ),
            ),
          )
          .returning('id')
          .execute(),
      )
      if (dropped.length > 0) {
        const candidates = dropped.map(({ id }) => id)
        yield* db.query((k) =>
          k.deleteFrom('AssistCandidateRevision').where('candidateId', 'in', candidates).execute(),
        )
      }
      yield* db.query((k) =>
        k
          .deleteFrom('AssistRun')
          .where('id', 'in', runs)
          .where((eb) =>
            eb.not(
              eb.exists(
                eb
                  .selectFrom('AssistCandidate as c')
                  .select(sql<number>`1`.as('one'))
                  .whereRef('c.runId', '=', 'AssistRun.id'),
              ),
            ),
          )
          .execute(),
      )
      yield* db.query((k) =>
        k.updateTable('AssistRun').set({ expiresAt: null }).where('id', 'in', runs).execute(),
      )
      return runs.length
    }),
  )

/** lets go of everything that is due, and says how many runs it visited */
export const sweep = Effect.fn('Assist.sweep')(function* () {
  const now = new Date(yield* Clock.currentTimeMillis)
  yield* cancelWaiting(now)
  yield* expireEnded
  let visited = 0
  for (;;) {
    const count = yield* purgeBatch(now)
    visited += count
    if (count < BATCH) return visited
  }
})

export const retentionLayer: Layer.Layer<never, never, Orm> = Layer.effectDiscard(
  sweep().pipe(
    Effect.catchCause((cause) => Effect.logWarning('assist retention failed', cause)),
    Effect.repeat(Schedule.spaced('1 hour')),
    Effect.forkScoped,
  ),
)
