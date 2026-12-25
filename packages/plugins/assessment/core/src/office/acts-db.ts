import { Effect } from 'effect'
import { sql, type SqlBool } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { staffReachOver } from '../access/db.ts'
import { db, epoch, msOf, uuids } from '../db/sql.ts'
import { REDETERMINATION_KINDS } from '../review/conclusion.ts'
import type { Query } from '../review/rounds-db.ts'
import { OFFICE_SOURCES } from '../round-claims/claims-db.ts'
import type { OfficeScope } from './asking.ts'
import type { OfficeActKind } from './kinds.ts'

// What the office did in a round, an act at a time: a determination made for
// several people at once, a file brought in, records taken back, one made
// anew.
//
// A determination and a file are kept as the acts they were. Taking back is
// kept record by record, and an act writes all of its lines at its one
// instant: here they are read back as that act.

/** where a list of acts goes on from */
export interface OfficeActKey {
  /** as it is stored, for a comparison that rounds nothing away */
  readonly at: string
  readonly id: string
}

export interface OfficeActRow extends OfficeActKey {
  readonly kind: OfficeActKind
  readonly happenedAt: number
  readonly byName: string | null
  readonly itemId: string
  readonly itemTitle: string
  /** how many records it made, or took back */
  readonly many: number
  /** why records were taken back or made anew */
  readonly reason: string | null
  readonly filename: string | null
  /** one of its records, for what all of them say */
  readonly sample: string | null
  /** a determination recorded alone, before there were acts of several */
  readonly alone: boolean
}

/** which acts somebody looks for */
export interface OfficeActsSought extends OfficeScope {
  /** the question, or somebody it was about */
  readonly search: string
}

/** the person a record is about, looked for by name or number, as far as the reader records on them */
const about = (sought: OfficeActsSought, entryId: ReturnType<typeof sql<string>>) => {
  const { tenantId, batchId, reach, search } = sought
  const pattern = likeContains(search)
  return (k: Query) =>
    k
      .selectFrom('Entry as ae')
      .innerJoin('BatchParticipant as abp', (join) =>
        join.onRef('abp.tenantId', '=', 'ae.tenantId').onRef('abp.id', '=', 'ae.participantId'),
      )
      .innerJoin('User as asu', (join) =>
        join.onRef('asu.tenantId', '=', 'abp.tenantId').onRef('asu.id', '=', 'abp.userId'),
      )
      .select('ae.id')
      .where('ae.tenantId', '=', tenantId)
      .where(sql<SqlBool>`ae.id = ${entryId}`)
      .where((eb) =>
        eb.or([eb('asu.displayName', 'ilike', pattern), eb('asu.businessNo', 'ilike', pattern)]),
      )
      .where((eb) =>
        staffReachOver({
          tenantId,
          batchId,
          userId: reach.userId,
          permissionCode: reach.permissionCode,
          anchorNodeId: eb.ref('abp.assessmentAnchorNodeId'),
          anchorPath: eb.ref('abp.anchorPath'),
        }),
      )
}

const NOTHING = sql<string | null>`null::text`

/** every act there was, as lines of one shape */
const acts = (k: Query, sought: OfficeActsSought) => {
  const { tenantId, batchId, search } = sought
  const named = search !== ''
  const pattern = likeContains(search)
  const titled = sql<SqlBool>`i.title ilike ${pattern}`
  const recorded = k
    .selectFrom('AdministrativeRecordOperation as o')
    .innerJoin('AssessmentItem as i', (join) =>
      join.onRef('i.tenantId', '=', 'o.tenantId').onRef('i.id', '=', 'o.itemId'),
    )
    .select([
      sql<string>`'recorded'`.as('kind'),
      'o.id as id',
      'o.createdAt as told',
      'o.actorId as by',
      'o.itemId as item',
      'o.recordedCount as many',
      NOTHING.as('why'),
      NOTHING.as('file'),
      sql<string | null>`(select r.entry_id from administrative_record_operation_rows r
        where r.tenant_id = o.tenant_id and r.operation_id = o.id
        order by r.participant_id limit 1)`.as('sample'),
      sql<boolean>`false`.as('alone'),
    ])
    .where('o.tenantId', '=', tenantId)
    .where('o.batchId', '=', batchId)
    .$if(named, (query) =>
      query.where((eb) =>
        eb.or([
          titled,
          eb.exists(
            eb
              .selectFrom('AdministrativeRecordOperationRow as r')
              .select('r.id')
              .whereRef('r.tenantId', '=', 'o.tenantId')
              .whereRef('r.operationId', '=', 'o.id')
              .where((of) => of.exists(about(sought, sql`r.entry_id`)(k))),
          ),
        ]),
      ),
    )
  // one recorded by itself is an act of one, with nothing but the record to say so
  const alone = k
    .selectFrom('Entry as e')
    .innerJoin('EntryRevision as er', (join) =>
      join.onRef('er.tenantId', '=', 'e.tenantId').onRef('er.id', '=', 'e.lastSubmittedRevisionId'),
    )
    .innerJoin('AssessmentItem as i', (join) =>
      join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
    )
    .select([
      sql<string>`'recorded'`.as('kind'),
      'e.id as id',
      'er.createdAt as told',
      'er.actorId as by',
      'e.itemId as item',
      sql<number>`1`.as('many'),
      NOTHING.as('why'),
      NOTHING.as('file'),
      'e.id as sample',
      sql<boolean>`true`.as('alone'),
    ])
    .where('e.tenantId', '=', tenantId)
    .where('e.batchId', '=', batchId)
    .where('e.source', '=', 'record')
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('AdministrativeRecordOperationRow as r')
            .select('r.id')
            .whereRef('r.tenantId', '=', 'e.tenantId')
            .whereRef('r.entryId', '=', 'e.id'),
        ),
      ),
    )
    .$if(named, (query) =>
      query.where((eb) => eb.or([titled, eb.exists(about(sought, sql`e.id`)(k))])),
    )
  const imported = k
    .selectFrom('AdministrativeEntryImport as m')
    .innerJoin('AssessmentItem as i', (join) =>
      join.onRef('i.tenantId', '=', 'm.tenantId').onRef('i.id', '=', 'm.itemId'),
    )
    .select([
      sql<string>`'imported'`.as('kind'),
      'm.id as id',
      'm.createdAt as told',
      'm.actorId as by',
      'm.itemId as item',
      'm.importedCount as many',
      'm.defaultBasis as why',
      'm.filenameSnapshot as file',
      sql<string | null>`(select r.entry_id from administrative_entry_import_rows r
        where r.tenant_id = m.tenant_id and r.import_id = m.id
        order by r.source_row_no limit 1)`.as('sample'),
      sql<boolean>`false`.as('alone'),
    ])
    .where('m.tenantId', '=', tenantId)
    .where('m.batchId', '=', batchId)
    .$if(named, (query) =>
      query.where((eb) =>
        eb.or([
          titled,
          eb.exists(
            eb
              .selectFrom('AdministrativeEntryImportRow as r')
              .select('r.id')
              .whereRef('r.tenantId', '=', 'm.tenantId')
              .whereRef('r.importId', '=', 'm.id')
              .where((of) => of.exists(about(sought, sql`r.entry_id`)(k))),
          ),
        ]),
      ),
    )
  const changed = k
    .selectFrom('EntryEvent as ev')
    .innerJoin('Entry as e', (join) =>
      join.onRef('e.tenantId', '=', 'ev.tenantId').onRef('e.id', '=', 'ev.entryId'),
    )
    .innerJoin('AssessmentItem as i', (join) =>
      join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
    )
    .where('ev.tenantId', '=', tenantId)
    .where('e.batchId', '=', batchId)
    .where('e.source', 'in', [...OFFICE_SOURCES])
  const revoked = changed
    .select([
      sql<string>`'revoked'`.as('kind'),
      sql<string>`min(ev.id::text)::uuid`.as('id'),
      'ev.createdAt as told',
      'ev.actorId as by',
      'e.itemId as item',
      sql<number>`count(*)::int`.as('many'),
      sql<string | null>`min(ev.reason)`.as('why'),
      NOTHING.as('file'),
      sql<string | null>`min(e.id::text)::uuid`.as('sample'),
      sql<boolean>`false`.as('alone'),
    ])
    .where('ev.kind', '=', 'voided-by-staff')
    .groupBy(['ev.createdAt', 'ev.actorId', 'e.itemId', 'i.title'])
    .$if(named, (query) =>
      query.having((eb) =>
        eb.or([titled, sql<SqlBool>`bool_or(${eb.exists(about(sought, sql`e.id`)(k))})`]),
      ),
    )
  const anew = changed
    .select([
      sql<string>`'anew'`.as('kind'),
      'ev.id as id',
      'ev.createdAt as told',
      'ev.actorId as by',
      'e.itemId as item',
      sql<number>`1`.as('many'),
      'ev.reason as why',
      NOTHING.as('file'),
      'e.id as sample',
      sql<boolean>`false`.as('alone'),
    ])
    .where('ev.kind', 'in', [...REDETERMINATION_KINDS])
    .$if(named, (query) =>
      query.where((eb) => eb.or([titled, eb.exists(about(sought, sql`e.id`)(k))])),
    )
  return recorded.unionAll(alone).unionAll(imported).unionAll(revoked).unionAll(anew)
}

/** the acts after one, the latest first */
export const officeActsAfter = (
  sought: OfficeActsSought,
  page: {
    readonly after?: OfficeActKey | undefined
    readonly only?: string | undefined
    readonly limit: number
  },
) =>
  db
    .query((k) =>
      k
        .selectFrom(acts(k, sought).as('act'))
        .innerJoin('AssessmentItem as i', (join) =>
          join.on('i.tenantId', '=', sought.tenantId).onRef('i.id', '=', 'act.item'),
        )
        .leftJoin('User as who', (join) =>
          join.on('who.tenantId', '=', sought.tenantId).onRef('who.id', '=', 'act.by'),
        )
        .select([
          'act.kind',
          'act.id',
          'act.item as itemId',
          'act.many',
          'act.why',
          'act.file',
          'act.sample',
          'act.alone',
          'i.title as itemTitle',
          'who.displayName as byName',
          sql<string>`act.told::text`.as('at'),
          epoch('act.told').as('toldMs'),
        ])
        .$if(page.only !== undefined, (query) => query.where('act.id', '=', page.only!))
        .$if(page.after !== undefined, (query) =>
          query.where(
            sql<SqlBool>`(act.told, act.id) < (${page.after!.at}::timestamptz, ${page.after!.id}::uuid)`,
          ),
        )
        .orderBy('act.told', 'desc')
        .orderBy('act.id', 'desc')
        .limit(page.limit)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row): OfficeActRow => ({
          kind: row.kind as OfficeActKind,
          id: row.id,
          at: row.at,
          happenedAt: msOf(row.toldMs),
          byName: row.byName,
          itemId: row.itemId,
          itemTitle: row.itemTitle,
          many: Number(row.many),
          reason: row.why,
          filename: row.file,
          sample: row.sample,
          alone: row.alone,
        })),
      ),
    )

/** how many acts there were at all */
export const officeActCount = (sought: OfficeActsSought) =>
  db
    .query((k) =>
      k
        .selectFrom(acts(k, sought).as('act'))
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ many }) => Number(many)))

type ActKey = Pick<OfficeActRow, 'kind' | 'id' | 'at' | 'alone' | 'sample' | 'itemId'>

/** the records each of these acts was about, a line for each */
const recordsOf = (k: Query, tenantId: string, acts: readonly ActKey[]) => {
  const of = (is: (act: ActKey) => boolean) => acts.filter(is)
  const one = of(({ kind, alone, sample }) => (alone || kind === 'anew') && sample !== null)
  const back = of(({ kind }) => kind === 'revoked')
  const ids = (some: readonly ActKey[]) => uuids(some.map(({ id }) => id))
  return k
    .selectFrom('AdministrativeRecordOperationRow as r')
    .select(['r.operationId as act', 'r.entryId'])
    .where('r.tenantId', '=', tenantId)
    .where((eb) =>
      eb(
        'r.operationId',
        '=',
        eb.fn.any(ids(of(({ kind, alone }) => kind === 'recorded' && !alone))),
      ),
    )
    .unionAll(
      k
        .selectFrom('AdministrativeEntryImportRow as r')
        .select(['r.importId as act', 'r.entryId'])
        .where('r.tenantId', '=', tenantId)
        .where((eb) =>
          eb('r.importId', '=', eb.fn.any(ids(of(({ kind }) => kind === 'imported')))),
        ),
    )
    .unionAll(
      k
        .selectFrom(
          sql<{ act: string; entry: string }>`(select * from unnest(
            ${ids(one)}, ${uuids(one.map(({ sample }) => sample!))}) as w (act, entry))`.as('w'),
        )
        .select(['w.act', 'w.entry as entryId']),
    )
    .unionAll(
      k
        .selectFrom(
          sql<{ act: string; item: string; at: Date }>`(select * from unnest(
            ${ids(back)}, ${uuids(back.map(({ itemId }) => itemId))},
            ${back.map(({ at }) => at)}::timestamptz[]) as w (act, item, at))`.as('w'),
        )
        .innerJoin('EntryEvent as ev', (join) =>
          join
            .on('ev.tenantId', '=', tenantId)
            .on('ev.kind', '=', 'voided-by-staff')
            .onRef('ev.createdAt', '=', 'w.at'),
        )
        .innerJoin('Entry as e', (join) =>
          join
            .onRef('e.tenantId', '=', 'ev.tenantId')
            .onRef('e.id', '=', 'ev.entryId')
            .onRef('e.itemId', '=', 'w.item')
            .on('e.source', 'in', [...OFFICE_SOURCES]),
        )
        .select(['w.act', 'e.id as entryId']),
    )
}

/** the records of these acts with the people they are about */
const recordedOf = (k: Query, tenantId: string, acts: readonly ActKey[]) =>
  k
    .selectFrom(recordsOf(k, tenantId, acts).as('of'))
    .innerJoin('Entry as e', (join) =>
      join.on('e.tenantId', '=', tenantId).onRef('e.id', '=', 'of.entryId'),
    )
    .innerJoin('BatchParticipant as bp', (join) =>
      join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
    )

/** what an act came to, counted from its records themselves and never kept beside them */
export interface OfficeActStand {
  /** of the records it was about, how many still stand */
  readonly left: number
  /** how many of its people the reader records on */
  readonly reached: number
}

export const officeActStands = (
  { tenantId, batchId, reach }: OfficeScope,
  acts: readonly ActKey[],
) =>
  acts.length === 0
    ? Effect.succeed(new Map<string, OfficeActStand>())
    : db
        .query((k) =>
          recordedOf(k, tenantId, acts)
            .select((eb) => [
              'of.act',
              eb.fn.countAll<string>().filterWhere('e.status', '<>', 'voided').as('left'),
              eb.fn
                .countAll<string>()
                .filterWhere(
                  staffReachOver({
                    tenantId,
                    batchId,
                    userId: reach.userId,
                    permissionCode: reach.permissionCode,
                    anchorNodeId: eb.ref('bp.assessmentAnchorNodeId'),
                    anchorPath: eb.ref('bp.anchorPath'),
                  }),
                )
                .as('reached'),
            ])
            .groupBy('of.act')
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): readonly [string, OfficeActStand] => [
                  row.act,
                  { left: Number(row.left), reached: Number(row.reached) },
                ]),
              ),
          ),
        )

/** somebody one act was about, and what became of the record */
export interface OfficeActPerson {
  readonly entryId: string
  readonly participantId: string
  readonly name: string
  readonly businessNo: string | null
  readonly unitName: string | null
  /** the record has been taken back since */
  readonly gone: boolean
}

/** the people an act was about, as far as the reader records on them */
export const peopleOfOfficeAct = (
  { tenantId, batchId, reach }: OfficeScope,
  act: ActKey,
  limit: number,
) =>
  db
    .query((k) =>
      recordedOf(k, tenantId, [act])
        .innerJoin('User as su', (join) =>
          join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
        )
        .leftJoin('OrgNode as un', (join) =>
          join
            .onRef('un.tenantId', '=', 'bp.tenantId')
            .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
        )
        .select([
          'e.id as entryId',
          'e.participantId',
          'e.status',
          'su.displayName as name',
          'su.businessNo',
          'un.name as unitName',
        ])
        .where((eb) =>
          staffReachOver({
            tenantId,
            batchId,
            userId: reach.userId,
            permissionCode: reach.permissionCode,
            anchorNodeId: eb.ref('bp.assessmentAnchorNodeId'),
            anchorPath: eb.ref('bp.anchorPath'),
          }),
        )
        .orderBy('un.path')
        .orderBy('un.sortOrder')
        .orderBy('un.name')
        .orderBy('su.businessNo')
        .orderBy('su.displayName')
        .orderBy('e.id')
        .limit(limit)
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map(({ status, ...person }): OfficeActPerson => ({
          ...person,
          gone: status === 'voided',
        })),
      ),
    )

/** the reason each of these records was taken back for, by whom and when */
export interface Revocation {
  readonly at: number
  readonly byName: string | null
  readonly reason: string | null
}

export const revocationsOf = (tenantId: string, entryIds: readonly string[]) =>
  entryIds.length === 0
    ? Effect.succeed(new Map<string, Revocation>())
    : db
        .query((k) =>
          k
            .selectFrom('EntryEvent as ev')
            .leftJoin('User as who', (join) =>
              join.onRef('who.tenantId', '=', 'ev.tenantId').onRef('who.id', '=', 'ev.actorId'),
            )
            .distinctOn('ev.entryId')
            .select([
              'ev.entryId',
              'ev.reason',
              'who.displayName as byName',
              epoch('ev.created_at').as('atMs'),
            ])
            .where('ev.tenantId', '=', tenantId)
            .where('ev.kind', '=', 'voided-by-staff')
            .where((eb) => eb('ev.entryId', '=', eb.fn.any(uuids(entryIds))))
            .orderBy('ev.entryId')
            .orderBy('ev.createdAt', 'desc')
            .execute(),
        )
        .pipe(
          Effect.map(
            (rows) =>
              new Map(
                rows.map((row): readonly [string, Revocation] => [
                  row.entryId,
                  { at: msOf(row.atMs), byName: row.byName, reason: row.reason },
                ]),
              ),
          ),
        )
