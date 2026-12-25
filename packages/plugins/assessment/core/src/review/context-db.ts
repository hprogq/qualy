import { Effect } from 'effect'
import { type Expression, sql } from 'kysely'
import { db } from '../db/sql.ts'

// What a reviewer sees beside the claim: how much of its question's limit is
// taken up, and what this desk decided today.

/** how many claims of this person on this question stand approved beside the one being judged */
export const approvedBeside = (input: {
  readonly tenantId: string
  readonly itemId: string
  readonly participantId: string
  readonly besides: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry')
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .where('tenantId', '=', input.tenantId)
        .where('itemId', '=', input.itemId)
        .where('participantId', '=', input.participantId)
        .where('id', '<>', input.besides)
        .where('status', '=', 'approved')
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.many)))

/** the event kinds a day's work counts: every word a reviewer said on a round */
const DECIDING_KINDS = [
  'approved',
  'rejected',
  'escalated',
  'opinion-approved',
  'opinion-rejected',
  'comment',
  'recommend-approve',
  'recommend-reject',
]

/** A calendar date includes both occurrences of a repeated local midnight. */
const onTodayIn = (createdAt: Expression<Date>, timezone: string) =>
  sql<boolean>`(${createdAt} at time zone ${timezone})::date = (now() at time zone ${timezone})::date`

/**
 * Decisions this person recorded on this batch today, on the batch's own
 * calendar. "Today" is the batch timezone's day, not the server's: the
 * counter greets whoever sits down in the morning, and mornings are local.
 */
export const decisionsToday = (input: {
  tenantId: string
  batchId: string
  userId: string
  timezone: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewEvent as re')
        .innerJoin('ReviewInstance as ri', (join) =>
          join.onRef('ri.tenantId', '=', 're.tenantId').onRef('ri.id', '=', 're.reviewInstanceId'),
        )
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('re.tenantId', '=', input.tenantId)
        .where('e.batchId', '=', input.batchId)
        .where('re.actorId', '=', input.userId)
        .where('re.kind', 'in', DECIDING_KINDS)
        .where((eb) => onTodayIn(eb.ref('re.createdAt'), input.timezone))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.count)))

/**
 * Panel votes this person cast on this batch today - counted beside the
 * event-shaped decisions, because a vote deliberately writes no event of
 * its own until its sitting concludes, and thirty filings judged in a
 * morning must not greet their judge as zero.
 */
export const votesToday = (input: {
  tenantId: string
  batchId: string
  userId: string
  timezone: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('ReviewVote as v')
        .innerJoin('ReviewPanel as p', (join) =>
          join.onRef('p.tenantId', '=', 'v.tenantId').onRef('p.id', '=', 'v.panelId'),
        )
        .innerJoin('ReviewInstance as ri', (join) =>
          join.onRef('ri.tenantId', '=', 'p.tenantId').onRef('ri.id', '=', 'p.reviewInstanceId'),
        )
        .innerJoin('Entry as e', (join) =>
          join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
        )
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('v.tenantId', '=', input.tenantId)
        .where('e.batchId', '=', input.batchId)
        .where('v.voterUserId', '=', input.userId)
        .where((eb) => onTodayIn(eb.ref('v.createdAt'), input.timezone))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map((row) => Number(row.count)))

/**
 * The groups a question counts into, the outermost first, each with the most
 * it may count for: what a claim adds is held to every one of them.
 */
export const groupsAbove = (input: {
  readonly tenantId: string
  readonly batchId: string
  readonly groupId: string
}) =>
  db
    .query((k) =>
      k
        .selectFrom('ScoreGroup')
        .select(['id', 'parentGroupId', 'name'])
        .select((eb) => eb.cast<string | null>('cap', 'text').as('cap'))
        .where('tenantId', '=', input.tenantId)
        .where('batchId', '=', input.batchId)
        .execute(),
    )
    .pipe(
      Effect.map((rows) => {
        const byId = new Map(rows.map((row) => [row.id, row] as const))
        const line: { readonly name: string; readonly cap: string | null }[] = []
        let at = byId.get(input.groupId)
        // a saved tree has no cycle; the bound keeps a bad one from hanging a page
        for (let depth = 0; at !== undefined && depth < 32; depth += 1) {
          line.unshift({ name: at.name, cap: at.cap })
          at = at.parentGroupId === null ? undefined : byId.get(at.parentGroupId)
        }
        return line
      }),
    )
