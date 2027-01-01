import { Effect } from 'effect'
import { sql } from 'kysely'
import type { Narrowing, TableOrder } from '@qualy/table'
import type { FieldColumn } from '../claims-table/columns.ts'
import { inWrittenOrder } from '@qualy/table/read'
import { readClaimsTable, type StandingColumn } from '../claims-table/read-db.ts'
import { staffReachOver } from '../access/db.ts'
import { db, epoch, msOrNull, uuids } from '../db/sql.ts'
import { CALLED, found, type Query } from '../review/rounds-db.ts'
import { CLAIM_STATES } from './states.ts'
import type { DeterminationWorth } from './worths.ts'
import { WAITS_FROM } from '../review/walk.ts'

// Every claim of a round that was handed in, for whoever answers for them:
// as a table narrowed and put in order by whatever its claims say, how many
// each question has, and whose they are.

/** whose claims somebody reads: everybody's where nothing is said */
export interface Reach {
  readonly userId: string
  /** any of these covering the participant */
  readonly permissionCode: readonly string[]
}

/** one act of the office that recorded something: on people it chose, or from a file */
export interface RecordingAct {
  readonly by: 'record' | 'import'
  readonly id: string
}

export interface ClaimScope {
  readonly tenantId: string
  readonly batchId: string
  readonly reach: Reach | undefined
  /** the claims on this question; the ones on every question still asked where none is named */
  readonly itemId: string | null
  /** and on those withdrawn since, where the scope is of no one question */
  readonly withdrawn?: boolean | undefined
  /** whatever became of it, and whoever's it is: a claim somebody names is told as it stands */
  readonly named?: boolean | undefined
  /** and of the people who were taken off the roster since */
  readonly former?: boolean | undefined
  /** only what the office recorded itself */
  readonly office?: boolean | undefined
  /** and of that only what one act of it recorded */
  readonly act?: RecordingAct | undefined
  /** only these participants' */
  readonly people: readonly string[]
  readonly search: string
}

/** how the office writes a claim nobody filed: by hand, or from a file */
export const OFFICE_SOURCES = ['record', 'import'] as const

/** when the version that is read was handed in: with the first round it was put to, or as it was written */
export const HANDED_IN = sql<Date>`coalesce(sent.at, er.created_at)`

/**
 * What stands of the round's claims. A draft and a claim taken back are their
 * owner's business and one given up claims nothing, so none of them is here
 * (§32.122) - unless its owner was given time with it, or the question went
 * and took the claim with it. Somebody no longer on the roster has none.
 */
export const claimsIn = (k: Query, scope: ClaimScope) =>
  k
    .selectFrom('Entry as e')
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
      join.onRef('er.tenantId', '=', 'e.tenantId').onRef('er.id', '=', 'e.lastSubmittedRevisionId'),
    )
    .innerJoin('AssessmentItemRevision as ir', (join) =>
      join.onRef('ir.tenantId', '=', 'er.tenantId').onRef('ir.id', '=', 'er.itemRevisionId'),
    )
    .leftJoin('OrgNode as un', (join) =>
      join
        .onRef('un.tenantId', '=', 'bp.tenantId')
        .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
    )
    .leftJoin('ReviewInstance as ri', (join) =>
      join.onRef('ri.tenantId', '=', 'e.tenantId').onRef('ri.id', '=', 'e.currentReviewInstanceId'),
    )
    .where('e.tenantId', '=', scope.tenantId)
    .where('e.batchId', '=', scope.batchId)
    .$if(scope.named !== true && scope.former !== true, (query) =>
      query.where('bp.status', '=', 'active'),
    )
    .$if(scope.named !== true, (query) =>
      query.where((eb) =>
        eb.or([
          eb('e.status', 'not in', ['draft', 'voided']),
          eb.and([eb('e.status', '=', 'draft'), eb('e.reviseBy', 'is not', null)]),
          eb('i.status', '=', 'voided'),
        ]),
      ),
    )
    .$if(scope.office === true, (query) => query.where('e.source', 'in', [...OFFICE_SOURCES]))
    .$if(scope.act !== undefined, (query) =>
      query.where((eb) =>
        eb.exists(
          scope.act!.by === 'record'
            ? eb
                .selectFrom('AdministrativeRecordOperationRow as did')
                .select('did.id')
                .whereRef('did.tenantId', '=', 'e.tenantId')
                .whereRef('did.entryId', '=', 'e.id')
                .where('did.operationId', '=', scope.act!.id)
            : eb
                .selectFrom('AdministrativeEntryImportRow as did')
                .select('did.id')
                .whereRef('did.tenantId', '=', 'e.tenantId')
                .whereRef('did.entryId', '=', 'e.id')
                .where('did.importId', '=', scope.act!.id),
        ),
      ),
    )
    .$if(scope.itemId !== null, (query) => query.where('e.itemId', '=', scope.itemId!))
    .$if(scope.itemId === null && scope.withdrawn !== true && scope.named !== true, (query) =>
      query.where('i.status', '=', 'active'),
    )
    .$if(scope.people.length > 0, (query) =>
      query.where((eb) => eb('e.participantId', '=', eb.fn.any(uuids(scope.people)))),
    )
    .$if(scope.search !== '', (query) => query.where((eb) => found(eb, scope.search)))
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

/** how a claim stands (states.ts), by the columns `claimsIn` joins */
export const STANDING_AS = sql<string>`case
  when i.status = 'voided' then 'off'
  when e.status = 'voided' then 'gone'
  when ri.state = 'blocked' then 'stuck'
  when ri.state = 'awaiting_supplement' or e.status in ('needs_revision', 'draft') then 'owner'
  -- a decided claim that is contested or looked at again is out once more
  when ri.state = 'active' or e.status = 'in_review' then 'review'
  when e.status = 'approved' then 'settled'
  else 'refused' end`

export interface TableAsked extends ClaimScope {
  /** the question's own fields, where the table is of one question */
  readonly fields: readonly FieldColumn[]
  /** what each determination comes to by the rule in force (worths.ts) */
  readonly worths: readonly DeterminationWorth[]
  /** only the people who stand at one of these places */
  readonly under: readonly string[] | null
  readonly narrowings: readonly Narrowing[]
  readonly order: TableOrder
  readonly page: number
  readonly limit: number
  readonly focus: string | null
  /** only these claims, whatever else they are */
  readonly only?: readonly string[] | undefined
}

const since = (key: string): StandingColumn => ({
  key,
  kind: 'moment',
  said: sql`(extract(epoch from b.since) * 1000)::bigint::text`,
  size: sql`extract(epoch from b.since)::float8`,
})
/** whose and which a claim is */
const WHOSE: readonly StandingColumn[] = [
  { key: 'person', kind: 'person', said: sql`b.unit::text`, rank: sql`b.stands` },
  { key: 'item', kind: 'question', said: sql`b.item::text`, rank: sql`b.item_place` },
  { key: 'called', kind: 'claim', said: sql`b.called` },
]
const RESULT: readonly StandingColumn[] = [
  { key: 'worth', kind: 'number', said: sql`b.worth`, size: sql`b.worth::float8` },
  {
    key: 'state',
    kind: 'state',
    said: sql`b.state`,
    rank: sql`array_position(${[...CLAIM_STATES]}::text[], b.state)::text`,
  },
]
/** the columns that are not a question's own fields, by the select below */
const STANDING: readonly StandingColumn[] = [...WHOSE, since('filed'), ...RESULT]
/** and those of what the office recorded: why, whether by hand or from a file, and when, for nobody handed it in */
const RECORDED: readonly StandingColumn[] = [
  ...WHOSE,
  { key: 'basis', kind: 'text', said: sql`b.basis` },
  { key: 'source', kind: 'choice', said: sql`b.source` },
  since('recorded'),
  ...RESULT,
]
/** since when a reviewer has had it, read only where it is asked by: no page has a column of it */
const WAITS: StandingColumn = {
  key: 'waits',
  kind: 'moment',
  size: sql`extract(epoch from b.waits)::float8`,
}
const keysOf = (columns: readonly StandingColumn[]): readonly string[] =>
  columns.map(({ key }) => key)
export const CLAIM_COLUMNS = keysOf([...STANDING, WAITS])
export const RECORD_COLUMNS = keysOf(RECORDED)
/** what was handed in last stands first */
export const LATEST_FIRST: TableOrder = { column: 'filed', down: true }
export const LATEST_RECORDED: TableOrder = { column: 'recorded', down: true }
/** what a row says beside its fields */
const TOLD = ['filed', 'recorded', 'basis', 'worth', 'state', 'item'] as const

/** a page of the claims, and what their columns hold */
export const claimsPage = (input: TableAsked) =>
  db.query(async (k) => {
    await inWrittenOrder(k)
    const { itemId, worths, only, office } = input
    const byWaiting = [input.order, ...input.narrowings].some(({ column }) => column === WAITS.key)
    const claims = claimsIn(k, input)
      .leftJoin('EntryRecognition as rec', (join) =>
        join
          .onRef('rec.tenantId', '=', 'e.tenantId')
          .onRef('rec.id', '=', 'e.currentRecognitionId')
          // one refused or sent back keeps the last it had, as history
          .on('e.status', '=', 'approved'),
      )
      .leftJoin(
        sql<{ item: string; said: unknown; amount: string }>`(
          select w.item, w.said::jsonb as said, w.amount from unnest(
            ${uuids(worths.map((one) => one.itemId))},
            ${worths.map((one) => JSON.stringify(one.values))}::text[],
            ${worths.map((one) => one.amount)}::text[]
          ) as w (item, said, amount))`.as('worth'),
        (join) =>
          join.onRef('worth.item', '=', 'e.itemId').on(sql<boolean>`worth.said = rec."values"`),
      )
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('ReviewInstance as fi')
            .select('fi.createdAt as at')
            .whereRef('fi.tenantId', '=', 'e.tenantId')
            .whereRef('fi.entryId', '=', 'e.id')
            .whereRef('fi.revisionId', '=', 'er.id')
            .orderBy('fi.roundNo')
            .limit(1)
            .as('sent'),
        (join) => join.onTrue(),
      )
      // since when its step has been the one to act (review/walk.ts)
      .leftJoinLateral(
        (eb) =>
          eb
            .selectFrom('ReviewEvent as re')
            .select('re.createdAt as at')
            .whereRef('re.tenantId', '=', 'ri.tenantId')
            .whereRef('re.reviewInstanceId', '=', 'ri.id')
            .where('re.kind', 'in', [...WAITS_FROM])
            .where('ri.state', 'in', ['active', 'blocked'])
            .where(sql<boolean>`${byWaiting}::boolean`)
            .orderBy('re.createdAt', 'desc')
            .limit(1)
            .as('heard'),
        (join) => join.onTrue(),
      )
      .select([
        'e.id as id',
        'bp.id as person',

        'bp.assessmentAnchorNodeId as unit',
        'bp.anchorPath as place',
        // the office determines anew without writing the record again
        (office === true
          ? sql<Date>`case when rec.source = 'redetermination' then rec.created_at else er.created_at end`
          : HANDED_IN
        ).as('since'),
        'heard.at as waits',
        'er.note as basis',
        'e.source as source',
        'er.itemRevisionId as revision',
        'er.payload as payload',
        'rec.values as determined',
        'rec.itemRevisionId as determined_by',
        'e.itemId as item',
        sql<string>`concat_ws(' ', un.name, su.business_no, su.display_name)`.as('stands'),
        sql<string>`lpad(i.sort_order::text, 8, '0') || i.title`.as('item_place'),
        (itemId === null ? CALLED : sql<string | null>`null::text`).as('called'),
        sql<string | null>`worth.amount`.as('worth'),
        STANDING_AS.as('state'),
      ])
      .$if(only !== undefined, (query) =>
        query.where((eb) => eb('e.id', '=', eb.fn.any(uuids(only!)))),
      )
    return readClaimsTable(k as never, {
      claims: sql`${claims}`,
      // the page of one question has no column to say which question it is
      standing: [
        ...(office === true ? RECORDED : STANDING).filter(
          ({ key }) => itemId === null || (key !== 'item' && key !== 'called'),
        ),
        ...(byWaiting ? [WAITS] : []),
      ],
      told: TOLD,
      fields: input.fields,
      narrowings: input.narrowings,
      under: input.under,
      order: input.order,
      page: input.page,
      limit: input.limit,
      focus: input.focus,
    })
  })

/** the unit each of these claims' people stands in, the units in the order they stand themselves */
export const unitsOfClaims = (tenantId: string, entryIds: readonly string[]) =>
  db
    .query((k) =>
      k
        .selectFrom('Entry as e')
        .innerJoin('BatchParticipant as bp', (join) =>
          join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
        )
        .leftJoin('OrgNode as un', (join) =>
          join
            .onRef('un.tenantId', '=', 'bp.tenantId')
            .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
        )
        .select(['e.id as entryId', 'un.id as unitId', 'un.name as unitName'])
        .where('e.tenantId', '=', tenantId)
        .where((eb) => eb('e.id', '=', eb.fn.any(uuids(entryIds))))
        .orderBy('un.path')
        .orderBy('un.sortOrder')
        .orderBy('un.name')
        .execute(),
    )
    .pipe(
      Effect.map(
        (rows) => new Map(rows.map((row) => [row.entryId, { id: row.unitId, name: row.unitName }])),
      ),
    )

/** how many claims there are on each question, and how many of them are out for review */
export const claimCounts = (scope: ClaimScope) =>
  db
    .query(async (k) => {
      await inWrittenOrder(k)
      return claimsIn(k, { ...scope, itemId: null, withdrawn: true })
        .select((eb) => ['e.itemId as itemId', eb.fn.countAll<string>().as('all')])
        .select(
          sql<string>`count(*) filter (where ${STANDING_AS} in ('stuck', 'review'))`.as('review'),
        )
        .groupBy('e.itemId')
        .execute()
    })
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          itemId: row.itemId,
          all: Number(row.all),
          review: Number(row.review),
        })),
      ),
    )

/** what each determination in force is, for the rule to say what it comes to */
export const determinationsIn = (
  scope: Pick<ClaimScope, 'tenantId' | 'batchId' | 'itemId'>,
  /** the one a claim stands on, and no other */
  entryId?: string,
) =>
  db.query((k) =>
    k
      .selectFrom('Entry as e')
      .innerJoin('AssessmentItem as i', (join) =>
        join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
      )
      .innerJoin('EntryRecognition as rec', (join) =>
        join
          .onRef('rec.tenantId', '=', 'e.tenantId')
          .onRef('rec.id', '=', 'e.currentRecognitionId'),
      )
      .select(['e.itemId', 'i.currentRevisionId as revisionId', 'rec.values'])
      .where('e.tenantId', '=', scope.tenantId)
      .where('e.batchId', '=', scope.batchId)
      .where('e.status', '=', 'approved')
      .where('i.status', '=', 'active')
      .$if(scope.itemId !== null, (query) => query.where('e.itemId', '=', scope.itemId!))
      .$if(entryId !== undefined, (query) => query.where('e.id', '=', entryId!))
      .groupBy(['e.itemId', 'i.currentRevisionId', 'rec.values'])
      .execute(),
  )

/** one claim of the page, with everything its line says */
export interface ClaimRow {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly status: string
  readonly source: string
  readonly reviseBy: number | null
  readonly participantId: string
  readonly participantUserId: string
  readonly participantStatus: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly roundState: string | null
  readonly completedAt: number | null
  readonly determinedAt: number | null
  readonly payload: unknown
  readonly formConfig: unknown
  readonly displayConfig: unknown
}

/** the claims a page shows, by id: read once the page knows which they are */
export const claimRowsOf = (tenantId: string, entryIds: readonly string[]) =>
  entryIds.length === 0
    ? Effect.succeed(new Map<string, ClaimRow>())
    : db
        .query((k) =>
          k
            .selectFrom('Entry as e')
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
              join
                .onRef('er.tenantId', '=', 'e.tenantId')
                .onRef('er.id', '=', 'e.lastSubmittedRevisionId'),
            )
            .innerJoin('AssessmentItemRevision as ir', (join) =>
              join
                .onRef('ir.tenantId', '=', 'er.tenantId')
                .onRef('ir.id', '=', 'er.itemRevisionId'),
            )
            .leftJoin('OrgNode as un', (join) =>
              join
                .onRef('un.tenantId', '=', 'bp.tenantId')
                .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
            )
            .leftJoin('ReviewInstance as ri', (join) =>
              join
                .onRef('ri.tenantId', '=', 'e.tenantId')
                .onRef('ri.id', '=', 'e.currentReviewInstanceId'),
            )
            .leftJoin('EntryRecognition as rec', (join) =>
              join
                .onRef('rec.tenantId', '=', 'e.tenantId')
                .onRef('rec.id', '=', 'e.currentRecognitionId'),
            )
            .select([
              'e.id as entryId',
              'e.itemId',
              'i.title as itemTitle',
              'e.status',
              'e.source',
              epoch('e.revise_by').as('reviseMs'),
              'bp.id as participantId',
              'bp.userId as participantUserId',
              'bp.status as participantStatus',
              'su.displayName as participantName',
              'su.businessNo',
              'un.name as unitName',
              'ri.state as roundState',
              epoch('ri.completed_at').as('completedMs'),
              epoch('rec.created_at').as('determinedMs'),
              'er.payload',
              'ir.formConfig',
              'ir.displayConfig',
            ])
            .where('e.tenantId', '=', tenantId)
            .where((eb) => eb('e.id', '=', eb.fn.any(uuids(entryIds))))
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): readonly [string, ClaimRow] => [
                  row.entryId,
                  {
                    entryId: row.entryId,
                    itemId: row.itemId,
                    itemTitle: row.itemTitle,
                    status: row.status,
                    source: row.source,
                    reviseBy: msOrNull(row.reviseMs),
                    participantId: row.participantId,
                    participantUserId: row.participantUserId,
                    participantStatus: row.participantStatus,
                    participantName: row.participantName,
                    businessNo: row.businessNo,
                    unitName: row.unitName,
                    roundState: row.roundState,
                    completedAt: msOrNull(row.completedMs),
                    determinedAt: msOrNull(row.determinedMs),
                    payload: row.payload,
                    formConfig: row.formConfig,
                    displayConfig: row.displayConfig,
                  },
                ]),
              ),
          ),
        )
