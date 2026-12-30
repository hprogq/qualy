import { Effect } from 'effect'
import { type SelectQueryBuilder, sql } from 'kysely'
import { db, epoch, msOf, type Schema, uuids } from '../db/sql.ts'
import { chainNames } from './chain-db.ts'
import { atHeldNode, mayActOn, roundActor } from './reviewers-db.ts'
import type { Query } from './rounds-db.ts'
import { JUDGED, WAITS_FROM } from './walk.ts'

// The reviewer's desk (§32.73, §32.120 ⑤): what waits for them, one line for
// each step they judge, and which of their asks have come back answered -
// enough for the overview to say, and the queue to be opened with.

/** how many questions, or claims, a line names before it says how many more */
const NAMED = 3

/** what a step is called: the administrator's name for it, or who holds it where */
interface StepName {
  readonly label: string | null
  readonly nodeName: string | null
  readonly roleNames: readonly string[]
}

export interface ReviewerDesk {
  readonly steps: readonly {
    readonly step: StepName
    readonly count: number
    /** the questions with most waiting, and how many questions there are */
    readonly items: readonly { readonly title: string; readonly count: number }[]
    readonly itemCount: number
    /** since when the claim that has waited longest has */
    readonly waitingSince: number
  }[]
  readonly answered: readonly {
    readonly step: StepName
    readonly count: number
    /** the latest answered, by who filed and the claim itself */
    readonly claims: readonly { readonly who: string | null; readonly entryId: string }[]
  }[]
}

/** where a round stands, as far as naming the step takes */
interface Standing {
  readonly label: string | null
  readonly nodeId: string | null
  readonly roleIds: readonly string[]
}

/**
 * Lines gathered under the step they stand at. A step with a name is one step
 * wherever it is held and on whichever question it appears; one without is
 * told by the roles that hold it.
 */
const byStep = <Row extends Standing>(rows: readonly Row[]) => {
  const groups = new Map<string, Row[]>()
  for (const row of rows) {
    const key = row.label === null ? [...row.roleIds].sort().join(' ') : `= ${row.label}`
    const held = groups.get(key)
    if (held === undefined) groups.set(key, [row])
    else held.push(row)
  }
  return [...groups.values()]
}

type RoundRow = SelectQueryBuilder<
  Schema & {
    ri: Schema['ReviewInstance']
    e: Schema['Entry']
    bp: Schema['BatchParticipant']
    er: Schema['EntryRevision']
  },
  'ri' | 'e' | 'bp' | 'er',
  object
>

/** whose queue it is, and in which batches */
interface Judging {
  readonly tenantId: string
  readonly userId: string
  readonly batchIds: readonly string[]
}

/** the rounds this person may act on: the same composition the queue itself is drawn with */
const heldBy = (k: Query, input: Judging): RoundRow =>
  k
    .selectFrom('ReviewInstance as ri')
    .innerJoin('Entry as e', (join) =>
      join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
    )
    .innerJoin('BatchParticipant as bp', (join) =>
      join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
    )
    .innerJoin('EntryRevision as er', (join) =>
      join.onRef('er.tenantId', '=', 'ri.tenantId').onRef('er.id', '=', 'ri.revisionId'),
    )
    .where('ri.tenantId', '=', input.tenantId)
    .where((eb) => eb('e.batchId', '=', eb.fn.any(uuids(input.batchIds))))
    .where((eb) => atHeldNode(input.tenantId, input.userId, eb.ref('ri.currentNodeId')))
    .where((eb) => mayActOn(roundActor(eb, input.tenantId, input.userId)))

const stepLabel = sql<string | null>`(
  select stage ->> 'label'
    from jsonb_array_elements(ri.effective_policy -> ri.current_route) stage
   where stage ->> 'id' = ri.current_stage_id
   limit 1)`

/** and of those the ones an ask of theirs has come back answered on, still to be read */
const answeredTo = (k: Query, input: Judging) =>
  heldBy(k, input)
    .innerJoin('ReviewSupplementRequest as sr', (join) =>
      join.onRef('sr.tenantId', '=', 'ri.tenantId').onRef('sr.reviewInstanceId', '=', 'ri.id'),
    )
    .where('sr.requestedBy', '=', input.userId)
    .where('sr.status', '=', 'answered')
    .where('ri.state', 'in', ['active', 'blocked'])
    // still unread by the step that asked: a round judged since has gone on
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('ReviewEvent as later')
            .select('later.id')
            .whereRef('later.tenantId', '=', 'sr.tenantId')
            .whereRef('later.reviewInstanceId', '=', 'sr.reviewInstanceId')
            .whereRef('later.createdAt', '>', 'sr.answeredAt')
            .where('later.kind', 'in', [...JUDGED]),
        ),
      ),
    )

/**
 * How many lines the desk has in each of these batches, and how many asks
 * have come back answered, told without reading what any of them says. A
 * batch with neither has no entry.
 */
export const deskLinesIn = Effect.fnUntraced(function* (input: Judging) {
  if (input.batchIds.length === 0) {
    return new Map<string, { readonly steps: number; readonly answered: number }>()
  }
  const waiting = yield* db.query((k) =>
    heldBy(k, input)
      .where('ri.state', '=', 'active')
      .select([
        'e.batchId',
        stepLabel.as('label'),
        'ri.currentNodeId as nodeId',
        'ri.currentRoleIds as roleIds',
      ])
      .distinct()
      .execute(),
  )
  const answered = yield* db.query((k) =>
    answeredTo(k, input)
      .select([
        'e.batchId',
        stepLabel.as('label'),
        'ri.currentNodeId as nodeId',
        'ri.currentRoleIds as roleIds',
      ])
      .distinct()
      .execute(),
  )
  const linesOf = (rows: typeof waiting, batchId: string) =>
    byStep(rows.filter((row) => row.batchId === batchId)).length
  return new Map(
    [...new Set([...waiting, ...answered].map(({ batchId }) => batchId))].map((batchId) => [
      batchId,
      { steps: linesOf(waiting, batchId), answered: linesOf(answered, batchId) },
    ]),
  )
})

export const reviewerDeskOf = (input: { tenantId: string; batchId: string; userId: string }) =>
  Effect.gen(function* () {
    const mine = { tenantId: input.tenantId, userId: input.userId, batchIds: [input.batchId] }

    const waiting = yield* db.query((k) =>
      k
        .selectFrom(
          heldBy(k, mine)
            .where('ri.state', '=', 'active')
            .select((eb) => [
              'e.itemId as questionId',
              stepLabel.as('label'),
              'ri.currentNodeId as nodeId',
              'ri.currentRoleIds as roleIds',
              // since the step before was done with, or whoever filed answered
              eb.fn
                .coalesce(
                  eb
                    .selectFrom('ReviewEvent as re')
                    .select((of) => of.fn.max('re.createdAt').as('at'))
                    .whereRef('re.tenantId', '=', 'ri.tenantId')
                    .whereRef('re.reviewInstanceId', '=', 'ri.id')
                    .where('re.kind', 'in', [...WAITS_FROM]),
                  'ri.createdAt',
                )
                .as('since'),
            ])
            .as('held'),
        )
        .innerJoin('AssessmentItem as i', (join) =>
          join.onRef('i.id', '=', 'held.questionId').on('i.tenantId', '=', input.tenantId),
        )
        .select((eb) => [
          'held.label',
          'held.nodeId',
          'held.roleIds',
          'i.id as itemId',
          'i.title',
          eb.fn.countAll<string>().as('count'),
        ])
        .select([sql<number>`(extract(epoch from min(held.since)) * 1000)::float8`.as('sinceMs')])
        .groupBy(['held.label', 'held.nodeId', 'held.roleIds', 'i.id', 'i.title'])
        .execute(),
    )
    const answered = yield* db.query((k) =>
      answeredTo(k, mine)
        .innerJoin('User as su', (join) =>
          join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
        )
        .select([
          'e.id as claimId',
          'su.displayName as who',
          stepLabel.as('label'),
          'ri.currentNodeId as nodeId',
          'ri.currentRoleIds as roleIds',
          epoch('sr.answered_at').as('answeredMs'),
        ])
        .orderBy('sr.answeredAt', 'desc')
        .execute(),
    )

    const unnamed = [...waiting, ...answered].filter((row) => row.label === null)
    const names = yield* chainNames({
      tenantId: input.tenantId,
      nodeIds: unnamed.flatMap((row) => (row.nodeId === null ? [] : [row.nodeId])),
      roleIds: unnamed.flatMap((row) => row.roleIds),
    })
    const nameOf = (rows: readonly Standing[]): StepName => {
      const [first] = rows
      if (first === undefined) return { label: null, nodeName: null, roleNames: [] }
      if (first.label !== null) return { label: first.label, nodeName: null, roleNames: [] }
      const nodes = new Set(rows.map((row) => row.nodeId))
      return {
        label: null,
        // held in several units it is named by the roles alone
        nodeName:
          nodes.size === 1 && first.nodeId !== null
            ? (names.nodes.get(first.nodeId) ?? null)
            : null,
        roleNames: first.roleIds.map((id) => names.roles.get(id) ?? id),
      }
    }

    return {
      steps: byStep(waiting)
        .map((rows) => {
          const items = new Map<string, { title: string; count: number }>()
          for (const row of rows) {
            const held = items.get(row.itemId) ?? { title: row.title, count: 0 }
            held.count += Number(row.count)
            items.set(row.itemId, held)
          }
          const most = [...items.values()].sort(
            (a, b) => b.count - a.count || (a.title < b.title ? -1 : 1),
          )
          return {
            step: nameOf(rows),
            count: most.reduce((sum, item) => sum + item.count, 0),
            items: most.slice(0, NAMED),
            itemCount: most.length,
            waitingSince: Math.min(...rows.map((row) => msOf(row.sinceMs))),
          }
        })
        .sort((a, b) => a.waitingSince - b.waitingSince),
      answered: byStep(answered).map((rows) => ({
        step: nameOf(rows),
        count: rows.length,
        claims: rows.slice(0, NAMED).map((row) => ({ who: row.who, entryId: row.claimId })),
      })),
    } satisfies ReviewerDesk
  })

/** the decisions and asks one reviewer has made in this round since midnight on its own clock */
export const judgedToday = (input: {
  tenantId: string
  batchId: string
  userId: string
  now: number
  zone: string
}) =>
  db
    .query((k) => {
      const midnight = sql`(date_trunc('day', to_timestamp(${input.now} / 1000.0)
        at time zone ${input.zone}::text) at time zone ${input.zone}::text)`
      return sql<{ many: number }>`
        select (
          select count(*)
            from review_events re
            join review_instances ri on ri.tenant_id = re.tenant_id and ri.id = re.review_instance_id
            join entries e on e.tenant_id = ri.tenant_id and e.id = ri.entry_id
           where re.tenant_id = ${input.tenantId} and re.actor_id = ${input.userId}
             and re.created_at >= ${midnight}
             and e.batch_id = ${input.batchId}
             and re.kind in (
               'approved', 'rejected', 'escalated', 'opinion-approved', 'opinion-rejected',
               'supplement-requested')
        ) + (
          select count(*)
            from review_votes v
            join review_panels p on p.tenant_id = v.tenant_id and p.id = v.panel_id
            join review_instances ri on ri.tenant_id = p.tenant_id and ri.id = p.review_instance_id
            join entries e on e.tenant_id = ri.tenant_id and e.id = ri.entry_id
           where v.tenant_id = ${input.tenantId} and v.voter_user_id = ${input.userId}
             and v.created_at >= ${midnight}
             and e.batch_id = ${input.batchId}
        ) as many`.execute(k)
    })
    .pipe(Effect.map(({ rows }) => Number(rows[0]?.many ?? 0)))
