import { Effect } from 'effect'
import { type Expression, sql } from 'kysely'
import { db, instant, msOrNull } from '../db/sql.ts'

// What somebody was given time for and has not done: an open ask, or a claim
// sent back. Only in rounds under way and for people still in them, because
// nobody else can act and nothing else may be ended over them.

type Query = Parameters<Parameters<typeof db.query>[0]>[0]

const openAsks = (k: Query) =>
  k
    .selectFrom('ReviewSupplementRequest as sr')
    .innerJoin('ReviewInstance as ri', (join) =>
      join.onRef('ri.tenantId', '=', 'sr.tenantId').onRef('ri.id', '=', 'sr.reviewInstanceId'),
    )
    .innerJoin('Entry as e', (join) =>
      join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
    )
    .innerJoin('BatchParticipant as bp', (join) =>
      join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
    )
    .innerJoin('AssessmentBatch as b', (join) =>
      join.onRef('b.tenantId', '=', 'e.tenantId').onRef('b.id', '=', 'e.batchId'),
    )
    .where('sr.status', '=', 'open')
    .where('sr.dueAt', 'is not', null)
    .where('ri.state', '=', 'awaiting_supplement')
    .where('bp.status', '=', 'active')
    .where('b.status', '=', 'active')

const returnedClaims = (k: Query) =>
  k
    .selectFrom('Entry as e')
    .innerJoin('BatchParticipant as bp', (join) =>
      join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
    )
    .innerJoin('AssessmentBatch as b', (join) =>
      join.onRef('b.tenantId', '=', 'e.tenantId').onRef('b.id', '=', 'e.batchId'),
    )
    .where('e.reviseBy', 'is not', null)
    .where('bp.status', '=', 'active')
    .where('b.status', '=', 'active')

/** the asks whose time is up, longest overdue first */
export const overdueAsks = (now: number, limit: number) =>
  db.query((k) =>
    openAsks(k)
      .select(['sr.tenantId', 'sr.id', 'e.batchId'])
      .where('sr.dueAt', '<=', instant(now))
      .orderBy('sr.dueAt')
      .orderBy('sr.id')
      .limit(limit)
      .execute(),
  )

/** the claims sent back whose time is up, longest overdue first */
export const overdueClaims = (now: number, limit: number) =>
  db.query((k) =>
    returnedClaims(k)
      .select(['e.tenantId', 'e.id', 'e.batchId'])
      .where('e.reviseBy', '<=', instant(now))
      .orderBy('e.reviseBy')
      .orderBy('e.id')
      .limit(limit)
      .execute(),
  )

/** the soonest of these instants, as epoch milliseconds */
const soonest = (at: Expression<Date | null>) =>
  sql<number | null>`(extract(epoch from min(${at})) * 1000)::float8`

/** the next instant some time given runs out, or null; one that has passed says so */
export const nextDeadlineAt = Effect.gen(function* () {
  const ask = yield* db.query((k) =>
    openAsks(k)
      .select(({ ref }) => soonest(ref('sr.dueAt')).as('at'))
      .executeTakeFirst(),
  )
  const claim = yield* db.query((k) =>
    returnedClaims(k)
      .select(({ ref }) => soonest(ref('e.reviseBy')).as('at'))
      .executeTakeFirst(),
  )
  const at = [msOrNull(ask?.at ?? null), msOrNull(claim?.at ?? null)].filter((one) => one !== null)
  return at.length === 0 ? null : Math.min(...at)
})
