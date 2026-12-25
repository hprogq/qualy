import { Effect } from 'effect'
import { type InferResult, type SelectQueryBuilder, sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { staffReachOver } from '../access/db.ts'
import type { Narrowing, TableOrder } from '../claims-table/columns.ts'
import { inWrittenOrder } from '../claims-table/planning.ts'
import { readClaimsTable, type StandingColumn } from '../claims-table/read-db.ts'
import { db, epoch, instant, msOf, msOrNull, uuids } from '../db/sql.ts'
import type { ResolvedPolicy, ReviewRoute } from '../review/chain.ts'
import { CALLED, found, type Query } from '../review/rounds-db.ts'
import { WAITS_FROM } from '../review/walk.ts'
import type { ClaimScope } from './claims-db.ts'
import { VERDICTS, type Verdict } from './verdicts.ts'

// Everything reviewers did with the claims of a round, act by act, whoever
// did it: a judgment said on a round, a ballot cast in a sitting, an ask for
// more - and what the office did outside any round, handing a claim back or
// determining it anew. An edit of the question that sends claims back is
// nobody's judgment of them, and is told by the question.

export interface ActScope extends Omit<ClaimScope, 'withdrawn'> {
  /** whose reading it is: what was done with their own claims is not theirs to look up here */
  readonly readerId: string
  /** from this instant on */
  readonly since: number | null
}

/** the words of a judgment, and which way each goes */
const SAID = {
  pass: ['approved', 'opinion-approved'],
  refuse: ['rejected', 'opinion-rejected'],
  raise: ['escalated'],
} as const
const ANEW = ['recognition-corrected', 'approval-revoked', 'rejection-overturned'] as const

const word = (text: string) => sql<string>`${text}::text`
const noWord = sql<string | null>`null::text`

/**
 * The acts one below another, one line each, whichever table keeps them.
 *
 * Their columns are named apart from the entities' own properties, which the
 * naming would spell differently outside than in (docs/notes/kysely.md).
 */
const actsIn = (k: Query, { tenantId, batchId }: ActScope) => {
  const rounds = () =>
    k
      .selectFrom('ReviewInstance as r')
      .innerJoin('Entry as of', (join) =>
        join.onRef('of.tenantId', '=', 'r.tenantId').onRef('of.id', '=', 'r.entryId'),
      )
      .where('r.tenantId', '=', tenantId)
      .where('of.batchId', '=', batchId)
  const said = rounds()
    .innerJoin('ReviewEvent as re', (join) =>
      join.onRef('re.tenantId', '=', 'r.tenantId').onRef('re.reviewInstanceId', '=', 'r.id'),
    )
    .select((eb) => [
      're.id as id',
      word('said').as('source'),
      'r.entryId as claimId',
      eb.ref('r.id').$castTo<string | null>().as('roundId'),
      eb.ref('r.revisionId').$castTo<string | null>().as('versionId'),
      eb.ref('re.actorId').$castTo<string | null>().as('by'),
      eb
        .case()
        .when('re.kind', 'in', [...SAID.pass])
        .then(word('pass'))
        .when('re.kind', 'in', [...SAID.refuse])
        .then(word('refuse'))
        .else(word('raise'))
        .end()
        .as('verdict'),
      eb.ref('re.createdAt').$castTo<Date>().as('at'),
      eb.ref('re.route').$castTo<string | null>().as('route'),
      eb.ref('re.stageId').$castTo<string | null>().as('stepId'),
      're.reason as reason',
      're.comment as comment',
      eb('re.recognitionReason', 'is not', null).$castTo<boolean>().as('moved'),
    ])
    .where('re.kind', 'in', [...SAID.pass, ...SAID.refuse, ...SAID.raise])
    .where('re.actorId', 'is not', null)
  const voted = rounds()
    .innerJoin('ReviewPanel as pnl', (join) =>
      join.onRef('pnl.tenantId', '=', 'r.tenantId').onRef('pnl.reviewInstanceId', '=', 'r.id'),
    )
    .innerJoin('ReviewVote as v', (join) =>
      join.onRef('v.tenantId', '=', 'pnl.tenantId').onRef('v.panelId', '=', 'pnl.id'),
    )
    .select((eb) => [
      'v.id as id',
      word('voted').as('source'),
      'r.entryId as claimId',
      eb.ref('r.id').$castTo<string | null>().as('roundId'),
      eb.ref('r.revisionId').$castTo<string | null>().as('versionId'),
      eb.ref('v.voterUserId').$castTo<string | null>().as('by'),
      eb
        .case('v.decision')
        .when('approve')
        .then(word('pass'))
        .else(word('refuse'))
        .end()
        .as('verdict'),
      eb.ref('v.createdAt').$castTo<Date>().as('at'),
      eb.ref('pnl.route').$castTo<string | null>().as('route'),
      eb.ref('pnl.stageId').$castTo<string | null>().as('stepId'),
      'v.reason as reason',
      'v.comment as comment',
      eb
        .and([eb('pnl.recognitionReason', 'is not', null), eb('v.decision', '=', 'approve')])
        .$castTo<boolean>()
        .as('moved'),
    ])
  const asked = rounds()
    .innerJoin('ReviewSupplementRequest as sr', (join) =>
      join.onRef('sr.tenantId', '=', 'r.tenantId').onRef('sr.reviewInstanceId', '=', 'r.id'),
    )
    // the round's own word of the ask says at which step it was made; the
    // two are written in one transaction, at its one instant
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('ReviewEvent as re')
          .select(['re.route', 're.stageId'])
          .whereRef('re.tenantId', '=', 'sr.tenantId')
          .whereRef('re.reviewInstanceId', '=', 'sr.reviewInstanceId')
          .whereRef('re.createdAt', '=', 'sr.createdAt')
          .where('re.kind', '=', 'supplement-requested')
          .limit(1)
          .as('there'),
      (join) => join.onTrue(),
    )
    .select((eb) => [
      'sr.id as id',
      word('asked').as('source'),
      'r.entryId as claimId',
      eb.ref('r.id').$castTo<string | null>().as('roundId'),
      eb.ref('r.revisionId').$castTo<string | null>().as('versionId'),
      eb.ref('sr.requestedBy').$castTo<string | null>().as('by'),
      word('ask').as('verdict'),
      eb.ref('sr.createdAt').$castTo<Date>().as('at'),
      eb.ref('there.route').$castTo<string | null>().as('route'),
      eb.ref('there.stageId').$castTo<string | null>().as('stepId'),
      noWord.as('reason'),
      eb.ref('sr.instructions').$castTo<string | null>().as('comment'),
      eb.lit(false).$castTo<boolean>().as('moved'),
    ])
  const outside = k
    .selectFrom('EntryEvent as ee')
    .innerJoin('Entry as of', (join) =>
      join.onRef('of.tenantId', '=', 'ee.tenantId').onRef('of.id', '=', 'ee.entryId'),
    )
    .select((eb) => [
      'ee.id as id',
      word('outside').as('source'),
      'ee.entryId as claimId',
      sql<string | null>`null::uuid`.as('roundId'),
      eb.ref('of.lastSubmittedRevisionId').$castTo<string | null>().as('versionId'),
      eb.ref('ee.actorId').$castTo<string | null>().as('by'),
      eb
        .case('ee.kind')
        .when('revision-required')
        .then(word('back'))
        .else(word('anew'))
        .end()
        .as('verdict'),
      eb.ref('ee.createdAt').$castTo<Date>().as('at'),
      noWord.as('route'),
      noWord.as('stepId'),
      noWord.as('reason'),
      eb.ref('ee.reason').$castTo<string | null>().as('comment'),
      eb('ee.kind', '<>', 'revision-required').$castTo<boolean>().as('moved'),
    ])
    .where('ee.tenantId', '=', tenantId)
    .where('of.batchId', '=', batchId)
    .where('ee.actorId', 'is not', null)
    .where((eb) =>
      eb.or([
        eb('ee.kind', 'in', [...ANEW]),
        eb.and([eb('ee.kind', '=', 'revision-required'), eb('ee.causeRevisionId', 'is', null)]),
      ]),
    )

  // One line type for every branch, read off the first rather than restated;
  // the constraint holds each branch's columns to it, whatever it joins.
  type Line = InferResult<typeof said>[number]
  type AnyLine = SelectQueryBuilder<any, any, Line>
  const asLine = <B extends AnyLine>(branch: B): AnyLine => branch
  return asLine(said).unionAll(asLine(voted)).unionAll(asLine(asked)).unionAll(asLine(outside))
}

/** the acts with their claims, whose they are and who did them */
const actsWithClaims = (k: Query, scope: ActScope) =>
  k
    .selectFrom(actsIn(k, scope).as('act'))
    .innerJoin('Entry as e', (join) =>
      join.onRef('e.id', '=', 'act.claimId').on('e.tenantId', '=', scope.tenantId),
    )
    .innerJoin('AssessmentItem as i', (join) =>
      join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
    )
    .innerJoin('BatchParticipant as bp', (join) =>
      join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
    )
    .innerJoin('User as su', (join) =>
      join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
    )
    .innerJoin('EntryRevision as er', (join) =>
      join.onRef('er.tenantId', '=', 'e.tenantId').onRef('er.id', '=', 'act.versionId'),
    )
    .innerJoin('AssessmentItemRevision as ir', (join) =>
      join.onRef('ir.tenantId', '=', 'er.tenantId').onRef('ir.id', '=', 'er.itemRevisionId'),
    )
    .leftJoin('User as doer', (join) =>
      join.onRef('doer.tenantId', '=', 'e.tenantId').onRef('doer.id', '=', 'act.by'),
    )
    .leftJoin('OrgNode as un', (join) =>
      join
        .onRef('un.tenantId', '=', 'bp.tenantId')
        .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
    )
    .leftJoin('ReviewInstance as ri', (join) =>
      join.onRef('ri.tenantId', '=', 'e.tenantId').onRef('ri.id', '=', 'act.roundId'),
    )
    .where('bp.userId', '<>', scope.readerId)
    .$if(scope.itemId !== null, (query) => query.where('e.itemId', '=', scope.itemId!))
    .$if(scope.people.length > 0, (query) =>
      query.where((eb) => eb('e.participantId', '=', eb.fn.any(uuids(scope.people)))),
    )
    .$if(scope.since !== null, (query) => query.where('act.at', '>=', instant(scope.since!)))
    .$if(scope.search !== '', (query) =>
      query.where((eb) => {
        const pattern = likeContains(scope.search)
        return eb.or([
          eb('doer.displayName', 'ilike', pattern),
          eb('act.reason', 'ilike', pattern),
          eb('act.comment', 'ilike', pattern),
          found(eb as never, scope.search) as never,
        ])
      }),
    )
    .$if(scope.reach !== undefined, (query) =>
      query.where((eb) =>
        staffReachOver({
          tenantId: scope.tenantId,
          batchId: scope.batchId,
          userId: scope.reach!.userId,
          permissionCode: scope.reach!.permissionCode,
          anchorNodeId: eb.ref('bp.assessmentAnchorNodeId'),
          anchorPath: eb.ref('bp.anchorPath'),
        }),
      ),
    )

export interface ActsAsked extends ActScope {
  /** only the people of the unit with this path, and of those below it */
  readonly under: string | null
  readonly narrowings: readonly Narrowing[]
  readonly order: TableOrder
  readonly page: number
  readonly limit: number
  readonly focus: string | null
  readonly only?: readonly string[] | undefined
  /** what several roles, and a reason and its words, are joined with where they are read */
  readonly between: { readonly names: string; readonly reason: string }
}

const STANDING: readonly StandingColumn[] = [
  { key: 'by', kind: 'reviewer', said: sql`b.by::text`, rank: sql`b.by_name` },
  { key: 'person', kind: 'person', said: sql`b.unit::text`, rank: sql`b.stands` },
  { key: 'step', kind: 'state', said: sql`b.step` },
  { key: 'item', kind: 'question', said: sql`b.item::text`, rank: sql`b.item_place` },
  { key: 'called', kind: 'claim', said: sql`b.called` },
  { key: 'moved', kind: 'state', said: sql`case when b.moved then 'yes' else 'no' end` },
  { key: 'opinion', kind: 'text', said: sql`nullif(btrim(b.opinion), '')` },
  { key: 'took', kind: 'span', size: sql`b.took` },
  { key: 'done', kind: 'moment', size: sql`extract(epoch from b.since)::float8` },
  {
    key: 'verdict',
    kind: 'state',
    said: sql`b.verdict`,
    rank: sql`array_position(${[...VERDICTS]}::text[], b.verdict)::text`,
  },
]
export const ACT_COLUMNS: readonly string[] = STANDING.map(({ key }) => key)
export const LATEST_ACT_FIRST: TableOrder = { column: 'done', down: true }

/** a page of the acts, and what their columns hold */
export const actsPage = (input: ActsAsked) =>
  db.query(async (k) => {
    await inWrittenOrder(k as never)
    const { only, between } = input
    const claims = actsWithClaims(k, input)
      // since when its step had been the one to act (review/walk.ts)
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('ReviewEvent as heard')
            .select('heard.createdAt as at')
            .whereRef('heard.tenantId', '=', 'ri.tenantId')
            .whereRef('heard.reviewInstanceId', '=', 'ri.id')
            .whereRef('heard.createdAt', '<', 'act.at')
            .where('heard.kind', 'in', [...WAITS_FROM])
            .orderBy('heard.createdAt', 'desc')
            .limit(1)
            .as('before'),
        (join) => join.onTrue(),
      )
      .select([
        'act.id as id',
        'bp.id as person',
        'bp.assessmentAnchorNodeId as unit',
        'bp.anchorPath as place',
        'act.at as since',
        'er.itemRevisionId as revision',
        'er.payload as payload',
        'act.by as by',
        'doer.displayName as by_name',
        'act.verdict as verdict',
        'act.moved as moved',
        'e.itemId as item',
        CALLED.as('called'),
        sql<string>`concat_ws(' ', un.name, su.business_no, su.display_name)`.as('stands'),
        sql<string>`lpad(i.sort_order::text, 8, '0') || i.title`.as('item_place'),
        sql<string>`concat_ws(${between.reason}, nullif(btrim(act.reason), ''), nullif(btrim(act.comment), ''))`.as(
          'opinion',
        ),
        sql<number | null>`case when ri.id is not null
          then extract(epoch from (act.at - coalesce(before.at, ri.created_at)))::float8 end`.as(
          'took',
        ),
        // the step in the round's own words for it, or who holds it
        sql<string | null>`(
          select coalesce(nullif(btrim(step ->> 'label'), ''), (
                   select string_agg(ro.name, ${between.names} order by ro.name) from roles ro
                    where ro.tenant_id = ri.tenant_id
                      and ro.id = any(array(select jsonb_array_elements_text(step -> 'roleIds'))::uuid[])))
            from jsonb_array_elements(ri.effective_policy -> act.route) step
           where step ->> 'id' = act."stepId" limit 1)`.as('step'),
      ])
      .$if(only !== undefined, (query) =>
        query.where((eb) => eb('act.id', '=', eb.fn.any(uuids(only!)))),
      )
    return readClaimsTable(k as never, {
      claims: sql`${claims}`,
      standing: STANDING,
      fields: [],
      narrowings: input.narrowings,
      under: input.under,
      order: input.order,
      page: input.page,
      limit: input.limit,
      focus: input.focus,
    })
  })

/** one act of the page, with everything its line says */
export interface ActRow {
  readonly id: string
  readonly source: string
  readonly at: number
  readonly verdict: Verdict
  readonly by: { readonly id: string; readonly name: string | null } | null
  readonly step: {
    readonly policy: ResolvedPolicy
    readonly route: ReviewRoute
    readonly stageId: string
  } | null
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly participantId: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly reason: string | null
  readonly comment: string | null
  readonly moved: boolean
  /** how long its step had been the one to act */
  readonly took: number | null
  readonly payload: unknown
  readonly formConfig: unknown
  readonly displayConfig: unknown
}

/** the acts chosen out of all of them, with everything their lines say, the earliest first */
const actRows = (
  scope: ActScope,
  chosen: { readonly acts: readonly string[] } | { readonly claims: readonly string[] },
) =>
  db
    .query((k) =>
      actsWithClaims(k, scope)
        .leftJoinLateral(
          (eb) =>
            eb
              .selectFrom('ReviewEvent as heard')
              .select('heard.createdAt as at')
              .whereRef('heard.tenantId', '=', 'ri.tenantId')
              .whereRef('heard.reviewInstanceId', '=', 'ri.id')
              .whereRef('heard.createdAt', '<', 'act.at')
              .where('heard.kind', 'in', [...WAITS_FROM])
              .orderBy('heard.createdAt', 'desc')
              .limit(1)
              .as('before'),
          (join) => join.onTrue(),
        )
        .select([
          'act.id as id',
          'act.source as source',
          epoch('act.at').as('atMs'),
          'act.verdict as verdict',
          'act.by as byId',
          'doer.displayName as byName',
          'act.route as route',
          'act.stepId as stepId',
          'ri.effectivePolicy as policy',
          'e.id as entryId',
          'e.itemId as itemId',
          'i.title as itemTitle',
          'bp.id as participantId',
          'su.displayName as participantName',
          'su.businessNo as businessNo',
          'un.name as unitName',
          'act.reason as reason',
          'act.comment as comment',
          'act.moved as moved',
          sql<number | null>`case when ri.id is not null
            then (extract(epoch from (act.at - coalesce(before.at, ri.created_at))) * 1000)::float8 end`.as(
            'tookMs',
          ),
          'er.payload as payload',
          'ir.formConfig as formConfig',
          'ir.displayConfig as displayConfig',
        ])
        .where((eb) =>
          'acts' in chosen
            ? eb('act.id', '=', eb.fn.any(uuids(chosen.acts)))
            : eb('e.id', '=', eb.fn.any(uuids(chosen.claims))),
        )
        .orderBy('act.at')
        .orderBy('act.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): ActRow => ({
          id: row.id,
          source: row.source,
          at: msOf(row.atMs),
          verdict: row.verdict as Verdict,
          by: row.byId === null ? null : { id: row.byId, name: row.byName },
          step:
            row.policy === null || row.route === null || row.stepId === null
              ? null
              : {
                  policy: row.policy,
                  route: row.route as ReviewRoute,
                  stageId: row.stepId,
                },
          entryId: row.entryId,
          itemId: row.itemId,
          itemTitle: row.itemTitle,
          participantId: row.participantId,
          participantName: row.participantName,
          businessNo: row.businessNo,
          unitName: row.unitName,
          reason: row.reason,
          comment: row.comment,
          moved: row.moved,
          took: msOrNull(row.tookMs),
          payload: row.payload,
          formConfig: row.formConfig,
          displayConfig: row.displayConfig,
        })),
      ),
    )

/** the acts a page shows, by id: read once the page knows which they are */
export const actRowsOf = (scope: ActScope, ids: readonly string[]) =>
  ids.length === 0
    ? Effect.succeed(new Map<string, ActRow>())
    : Effect.map(actRows(scope, { acts: ids }), (rows) => new Map(rows.map((row) => [row.id, row])))

/** everything done with these claims, claim by claim, the earliest first */
export const actRowsOfClaims = (scope: ActScope, entryIds: readonly string[]) =>
  entryIds.length === 0
    ? Effect.succeed<readonly ActRow[]>([])
    : Effect.map(actRows(scope, { claims: entryIds }), (rows) => {
        const of = new Map<string, ActRow[]>()
        for (const row of rows) {
          const acts = of.get(row.entryId)
          if (acts === undefined) of.set(row.entryId, [row])
          else acts.push(row)
        }
        return entryIds.flatMap((id) => of.get(id) ?? [])
      })

/** how many acts there are, for the contents of the page */
export const actCount = (scope: ActScope) =>
  db
    .query(async (k) => {
      await inWrittenOrder(k as never)
      return actsWithClaims(k, scope)
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .executeTakeFirstOrThrow()
    })
    .pipe(Effect.map((row) => Number(row.many)))

/** how many of the acts were on the claims of each of these people */
export const actsOfEach = (scope: ActScope) =>
  db
    .query(async (k) => {
      await inWrittenOrder(k as never)
      return actsWithClaims(k, scope)
        .select((eb) => ['e.participantId as participantId', eb.fn.countAll<string>().as('many')])
        .groupBy('e.participantId')
        .execute()
    })
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.participantId, Number(row.many)]))))

/** whoever did these acts, by name, with how much each of them did, whoever did most first */
export const doersOf = (scope: ActScope) =>
  db
    .query(async (k) => {
      await inWrittenOrder(k as never)
      return actsWithClaims(k, scope)
        .select((eb) => [
          'act.by as id',
          'doer.displayName as name',
          eb.fn.countAll<string>().as('many'),
        ])
        .groupBy(['act.by', 'doer.displayName'])
        .orderBy((eb) => eb.fn.countAll(), 'desc')
        .orderBy('doer.displayName')
        .execute()
    })
    .pipe(
      Effect.map((rows) =>
        rows.flatMap((row) =>
          row.id === null ? [] : [{ id: row.id, name: row.name, many: Number(row.many) }],
        ),
      ),
    )
