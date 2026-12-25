import { sql } from 'kysely'
import { db, uuids } from '../db/sql.ts'

// Taking people off a roster, and what that ends.

/** the rounds of review that have not finished */
const OPEN_ROUNDS = ['active', 'blocked', 'awaiting_supplement']
/** a decided claim that is contested or looked at again keeps its conclusion when the round ends */
const RECONSIDERS = ['appeal', 'reopen']

/** what taking some people off the roster does to their claims */
export interface RemovalEffect {
  /** first reviews that end, each claim becoming a draft again */
  readonly drafts: number
  /** appeals and second looks that end, each claim keeping its conclusion */
  readonly held: number
  /** decided claims, which stay as they are and count no more */
  readonly decided: number
}

export const removalEffect = (tenantId: string, participantIds: readonly string[]) =>
  db.query((k) =>
    k
      .selectFrom('Entry as e')
      .leftJoin('ReviewInstance as ri', (join) =>
        join
          .onRef('ri.tenantId', '=', 'e.tenantId')
          .onRef('ri.id', '=', 'e.currentReviewInstanceId')
          .on('ri.state', 'in', OPEN_ROUNDS),
      )
      .select([
        sql<number>`(count(*) filter (where ri.id is not null and ri.origin <> all(${RECONSIDERS}::text[])))::int`.as(
          'drafts',
        ),
        sql<number>`(count(*) filter (where ri.origin = any(${RECONSIDERS}::text[])))::int`.as(
          'held',
        ),
        sql<number>`(count(*) filter (where e.status in ('approved', 'rejected')))::int`.as(
          'decided',
        ),
      ])
      .where('e.tenantId', '=', tenantId)
      .where((eb) => eb('e.participantId', '=', eb.fn.any(uuids(participantIds))))
      .executeTakeFirstOrThrow(),
  )
