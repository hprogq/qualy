import { Effect } from 'effect'
import { type Expression, expressionBuilder, sql } from 'kysely'
import type { FieldColumn, Narrowing, TableOrder } from '../claims-table/columns.ts'
import { readClaimsTable, type StandingColumn } from '../claims-table/read-db.ts'
import { db, epoch, instant, msOf, msOrNull, type Schema, uuids } from '../db/sql.ts'
import type { CourseRound } from '../entry/course-db.ts'
import type { ReviewRoute } from './chain.ts'
import { atHeldNode, mayActOn, roundActor } from './reviewers-db.ts'
import { CALLED, found, type Query, roundsOf } from './rounds-db.ts'
import { ROUND_SORTS, type RoundSort } from './round-sorts.ts'
import { requirementsOf } from './supplement-db.ts'
import { WAITS_FROM } from './walk.ts'

// What waits for a reviewer: the rounds whose step they may judge now, as a
// table narrowed and put in order by whatever its claims say, and what they
// have asked for and not been given.

/**
 * A round in the queue whose reviewer asked for more and was answered: it is
 * back in the queue, and the answer is what to read first.
 */
const answeredAsk = (r: {
  readonly tenantId: Expression<string>
  readonly instanceId: Expression<string>
}) => {
  const eb = expressionBuilder<Schema>()
  return eb.exists(
    eb
      .selectFrom('ReviewSupplementRequest as ask')
      .select('ask.id')
      .where('ask.tenantId', '=', r.tenantId)
      .where('ask.reviewInstanceId', '=', r.instanceId)
      .where('ask.status', '=', 'answered'),
  )
}

interface Reader {
  readonly tenantId: string
  readonly batchId: string
  readonly userId: string
}

/**
 * Join the queue's tables in the order they are written, and compile nothing,
 * for the rest of the read-only transaction the page runs in.
 *
 * The authorised queue is one round joined to its claim, its question and its
 * person, with the reviewer's standing pulled up beside them as semi-joins,
 * and every one of its statements was planned afresh: about 25 ms of planning
 * against 2 ms of running. The written order is already the one worth running
 * - the rounds narrowed by tenant, state and the reviewer's units, then a key
 * lookup per joined row - so searching for another bought nothing. Measured
 * on the demonstration baseline: planning 16-28 ms down to 4 ms, running
 * unchanged. The table's one long statement is likewise not worth compiling
 * each time it is asked: with 20,000 claims waiting for one reviewer that was
 * 1.3 of its 2.2 seconds. SET LOCAL ends with the transaction, which is the
 * caller's (the service opens one per page) and never a pooled session.
 */
const inWrittenOrder = async (k: Query) => {
  await sql`set local join_collapse_limit = 1`.execute(k)
  await sql`set local jit = off`.execute(k)
}

/**
 * Every active round of the batch whose step the reader may judge. Pull
 * model - the step names roles, never a person, so nothing here is assigned,
 * only answered.
 */
const waitingFor = (k: Query, { tenantId, batchId, userId }: Reader) =>
  roundsOf(k)
    .where('ri.tenantId', '=', tenantId)
    .where('e.batchId', '=', batchId)
    .where('ri.state', '=', 'active')
    .where((eb) => atHeldNode(tenantId, userId, eb.ref('ri.currentNodeId')))
    .where((eb) => mayActOn(roundActor(eb, tenantId, userId)))

export interface WaitingRequest extends Reader {
  /** only the claims on this question, whose own fields are then columns */
  readonly itemId: string | null
  readonly fields: readonly FieldColumn[]
  /** only the people of the unit with this path, and of those below it */
  readonly under: string | null
  readonly search: string
  readonly narrowings: readonly Narrowing[]
  readonly order: TableOrder
  readonly page: number
  readonly limit: number
  readonly focus: string | null
  /** the rounds dealt with a moment ago, which a page read since may still hold */
  readonly exclude: readonly string[]
  readonly now: number
}

/** the columns of what waits that are not a question's own fields, by the select below */
const STANDING: readonly StandingColumn[] = [
  { key: 'person', kind: 'person', said: sql`b.unit::text`, rank: sql`b.stands` },
  { key: 'item', kind: 'question', said: sql`b.item::text`, rank: sql`b.item_place` },
  { key: 'called', kind: 'claim', said: sql`b.called` },
  {
    key: 'round',
    kind: 'state',
    said: sql`b.round`,
    rank: sql`array_position(${[...ROUND_SORTS]}::text[], b.round)::text`,
  },
  { key: 'filed', kind: 'moment', size: sql`extract(epoch from b.filed)::float8` },
  { key: 'waited', kind: 'span', size: sql`b.waited` },
]
export const WAITING_COLUMNS: readonly string[] = STANDING.map(({ key }) => key)
/** whoever has waited longest stands first */
export const LONGEST_FIRST: TableOrder = { column: 'waited', down: true }

/** a page of what waits for the reader, and what its columns hold */
export const waitingPage = (input: WaitingRequest) =>
  db.query(async (k) => {
    await inWrittenOrder(k)
    const { itemId, search, exclude } = input
    const claims = waitingFor(k, input)
      // since when its step has been the one to act (review/walk.ts)
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('ReviewEvent as re')
            .select('re.createdAt as at')
            .whereRef('re.tenantId', '=', 'ri.tenantId')
            .whereRef('re.reviewInstanceId', '=', 'ri.id')
            .where('re.kind', 'in', [...WAITS_FROM])
            .orderBy('re.createdAt', 'desc')
            .limit(1)
            .as('heard'),
        (join) => join.onTrue(),
      )
      .select((eb) => {
        const since = eb.fn.coalesce('heard.at', 'ri.createdAt')
        return [
          'ri.id as id',
          'bp.id as person',
          'bp.assessmentAnchorNodeId as unit',
          'bp.anchorPath as place',
          since.as('since'),
          'er.itemRevisionId as revision',
          'er.payload as payload',
          'e.itemId as item',
          'ri.createdAt as filed',
          sql<string>`concat_ws(' ', un.name, su.business_no, su.display_name)`.as('stands'),
          sql<string>`lpad(i.sort_order::text, 8, '0') || i.title`.as('item_place'),
          (itemId === null ? CALLED : sql<string | null>`null::text`).as('called'),
          sql<number>`extract(epoch from (${instant(input.now)} - ${since}))::float8`.as('waited'),
          eb
            .case()
            .when('ri.origin', '=', 'appeal')
            .then('appeal')
            .when('ri.origin', '=', 'reopen')
            .then('reopened')
            .when('ri.currentRoute', '=', 'escalation')
            .then('raised')
            .when(answeredAsk({ tenantId: eb.ref('ri.tenantId'), instanceId: eb.ref('ri.id') }))
            .then('added')
            .when('ri.roundNo', '>', 1)
            .then('again')
            .else('first')
            .end()
            .as('round'),
        ]
      })
      .$if(itemId !== null, (query) => query.where('e.itemId', '=', itemId!))
      .$if(exclude.length > 0, (query) => query.where('ri.id', 'not in', [...exclude]))
      .$if(search !== '', (query) => query.where((eb) => found(eb, search)))
    return readClaimsTable(k as never, {
      claims: sql`${claims}`,
      // the page of one question has no column to say which question it is
      standing: STANDING.filter(
        ({ key }) => itemId === null || (key !== 'item' && key !== 'called'),
      ),
      fields: input.fields,
      narrowings: input.narrowings,
      under: input.under,
      order: input.order,
      page: input.page,
      limit: input.limit,
      focus: input.focus,
    })
  })

/** one round of the page, with everything its line and its ring say */
export interface WaitingRow {
  readonly round: CourseRound
  readonly itemTitle: string
  readonly participantId: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly supplemented: boolean
  readonly payload: unknown
  readonly formConfig: unknown
  readonly displayConfig: unknown
}

/** the rounds a page shows, by id: read once the page knows which they are */
export const waitingRowsOf = (tenantId: string, instanceIds: readonly string[]) =>
  instanceIds.length === 0
    ? Effect.succeed(new Map<string, WaitingRow>())
    : db
        .query((k) =>
          roundsOf(k)
            .select((eb) => [
              'ri.id as instanceId',
              'ri.entryId',
              'e.itemId',
              'ri.roundNo',
              'ri.origin',
              'ri.state',
              'ri.outcome',
              'ri.effectivePolicy',
              'ri.currentRoute',
              'ri.currentStageId',
              'i.title as itemTitle',
              'bp.id as participantId',
              'su.displayName as participantName',
              'su.businessNo',
              'un.name as unitName',
              'er.payload',
              'ir.formConfig',
              'ir.displayConfig',
              epoch('ri.created_at').as('startedMs'),
              answeredAsk({
                tenantId: eb.ref('ri.tenantId'),
                instanceId: eb.ref('ri.id'),
              }).as('supplemented'),
            ])
            .where('ri.tenantId', '=', tenantId)
            .where((eb) => eb('ri.id', '=', eb.fn.any(uuids(instanceIds))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): readonly [string, WaitingRow] => [
                  row.instanceId,
                  {
                    round: {
                      id: row.instanceId,
                      entryId: row.entryId,
                      itemId: row.itemId,
                      roundNo: row.roundNo,
                      origin: row.origin,
                      state: row.state,
                      outcome: row.outcome,
                      policy: row.effectivePolicy,
                      route: row.currentRoute as ReviewRoute,
                      stageId: row.currentStageId,
                      startedAt: msOf(row.startedMs),
                    },
                    itemTitle: row.itemTitle,
                    participantId: row.participantId,
                    participantName: row.participantName,
                    businessNo: row.businessNo,
                    unitName: row.unitName,
                    supplemented: row.supplemented === true,
                    payload: row.payload,
                    formConfig: row.formConfig,
                    displayConfig: row.displayConfig,
                  },
                ]),
              ),
          ),
        )

export const roundSortOf = ({ round, supplemented }: WaitingRow): RoundSort =>
  round.origin === 'appeal'
    ? 'appeal'
    : round.origin === 'reopen'
      ? 'reopened'
      : round.route === 'escalation'
        ? 'raised'
        : supplemented
          ? 'added'
          : round.roundNo > 1
            ? 'again'
            : 'first'

/** how much waits for the reader on each question that has anything waiting */
export const waitingByItem = (reader: Reader) =>
  db
    .query(async (k) => {
      await inWrittenOrder(k)
      return waitingFor(k, reader)
        .select((eb) => ['e.itemId as itemId', eb.fn.countAll<string>().as('waiting')])
        .groupBy('e.itemId')
        .execute()
    })
    .pipe(
      Effect.map((rows) => new Map(rows.map((row) => [row.itemId, Number(row.waiting)] as const))),
    )

/** the questions of the batch the reader has judged claims on, whatever waits there now */
export const judgedItemsOf = ({ tenantId, batchId, userId }: Reader) =>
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
        .select('e.itemId as itemId')
        .distinct()
        .where('re.tenantId', '=', tenantId)
        .where('e.batchId', '=', batchId)
        .where('re.actorId', '=', userId)
        .where('re.kind', 'in', ['approved', 'rejected', 'escalated', 'supplement-requested'])
        .union(
          k
            .selectFrom('ReviewVote as v')
            .innerJoin('ReviewPanel as pa', (join) =>
              join.onRef('pa.tenantId', '=', 'v.tenantId').onRef('pa.id', '=', 'v.panelId'),
            )
            .innerJoin('ReviewInstance as ri', (join) =>
              join
                .onRef('ri.tenantId', '=', 'pa.tenantId')
                .onRef('ri.id', '=', 'pa.reviewInstanceId'),
            )
            .innerJoin('Entry as e', (join) =>
              join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
            )
            .select('e.itemId as itemId')
            .distinct()
            .where('v.tenantId', '=', tenantId)
            .where('e.batchId', '=', batchId)
            .where('v.voterUserId', '=', userId),
        )
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map((row) => row.itemId)))

/** the units these people stand in and every unit above those, with where each stands */
export const unitsAbove = (tenantId: string, unitIds: readonly string[]) =>
  unitIds.length === 0
    ? Effect.succeed([])
    : db.query((k) =>
        k
          .selectFrom('OrgNode as above')
          .select(['above.id', 'above.name', 'above.parentId', 'above.sortOrder'])
          .where('above.tenantId', '=', tenantId)
          .where((eb) =>
            eb.exists(
              eb
                .selectFrom('OrgNode as unit')
                .select('unit.id')
                .whereRef('unit.tenantId', '=', 'above.tenantId')
                .where((of) => of('unit.id', '=', of.fn.any(uuids(unitIds))))
                .where(sql<boolean>`unit.path <@ above.path`),
            ),
          )
          .orderBy('above.depth')
          .orderBy('above.sortOrder')
          .orderBy('above.name')
          .execute(),
      )

/** where a unit stands, for narrowing to it and everything below it; null for one that is not there */
export const pathOfUnit = (tenantId: string, unitId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('OrgNode')
        .select('path')
        .where('tenantId', '=', tenantId)
        .where('id', '=', unitId)
        .executeTakeFirst(),
    )
    .pipe(Effect.map((row) => (row === undefined ? null : String(row.path))))

/** one ask that is out, as the reviewer who sent it follows it up */
export interface AskedRow {
  readonly requestId: string
  readonly instanceId: string
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly instructions: string
  readonly wants: readonly { readonly label: string; readonly kind: 'text' | 'file' }[]
  readonly requestedAt: number
  /** null where the round set no deadline as it was asked */
  readonly dueAt: number | null
  readonly payload: unknown
  readonly formConfig: unknown
  readonly displayConfig: unknown
}

/**
 * What the reader has asked for and not been given yet, the soonest to run
 * out first. An open ask is one reviewer's unfinished business, not the
 * step's: only its sender is waiting on it (§32.70).
 */
export const askedPage = (
  input: Reader & { readonly search: string; readonly page: number; readonly limit: number },
) =>
  db.query(async (k) => {
    await inWrittenOrder(k)
    const asked = roundsOf(k)
      .innerJoin('ReviewSupplementRequest as sr', (join) =>
        join.onRef('sr.tenantId', '=', 'ri.tenantId').onRef('sr.reviewInstanceId', '=', 'ri.id'),
      )
      .where('sr.tenantId', '=', input.tenantId)
      .where('e.batchId', '=', input.batchId)
      .where('sr.status', '=', 'open')
      .where('sr.requestedBy', '=', input.userId)
      .where('ri.state', '=', 'awaiting_supplement')
      .where((eb) => atHeldNode(input.tenantId, input.userId, eb.ref('ri.currentNodeId')))
      .where((eb) => mayActOn(roundActor(eb, input.tenantId, input.userId)))
      .$if(input.search !== '', (query) => query.where((eb) => found(eb, input.search)))
    const { total } = await asked
      .select((eb) => eb.fn.countAll<string>().as('total'))
      .executeTakeFirstOrThrow()
    const rows = await asked
      .select([
        'sr.id as requestId',
        'sr.reviewInstanceId as instanceId',
        'ri.entryId',
        'e.itemId',
        'i.title as itemTitle',
        'su.displayName as participantName',
        'su.businessNo',
        'un.name as unitName',
        'sr.instructions',
        'sr.requirements',
        'er.payload',
        'ir.formConfig',
        'ir.displayConfig',
        epoch('sr.created_at').as('requestedMs'),
        epoch('sr.due_at').as('dueMs'),
      ])
      .orderBy('sr.dueAt', (order) => order.asc().nullsLast())
      .orderBy('sr.createdAt')
      .orderBy('sr.id')
      .limit(input.limit)
      .offset((input.page - 1) * input.limit)
      .execute()
    return {
      total: Number(total),
      items: rows.map((row): AskedRow => ({
        requestId: row.requestId,
        instanceId: row.instanceId,
        entryId: row.entryId,
        itemId: row.itemId,
        itemTitle: row.itemTitle,
        participantName: row.participantName,
        businessNo: row.businessNo,
        unitName: row.unitName,
        instructions: row.instructions,
        wants: (requirementsOf(row.requirements) ?? []).map(({ label, kind }) => ({ label, kind })),
        requestedAt: msOf(row.requestedMs),
        dueAt: msOrNull(row.dueMs),
        payload: row.payload,
        formConfig: row.formConfig,
        displayConfig: row.displayConfig,
      })),
    }
  })
