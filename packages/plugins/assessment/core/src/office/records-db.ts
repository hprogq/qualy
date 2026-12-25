import { Effect } from 'effect'
import { likeContains, pageWindow } from '@qualy/api-kit/schema'
import { sql } from 'kysely'
import { staffReachOver } from '../access/db.ts'
import { db } from '../db/sql.ts'
import type { Query } from '../review/rounds-db.ts'
import { OFFICE_SOURCES } from '../round-claims/claims-db.ts'
import type { OfficeScope } from './asking.ts'

// What the office has recorded, question by question, and what of it was
// taken back again.

/** the records of a round about the people the reader may record on, whatever became of them */
const recordsIn = (k: Query, { tenantId, batchId, reach }: OfficeScope) =>
  k
    .selectFrom('Entry as e')
    .innerJoin('BatchParticipant as bp', (join) =>
      join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
    )
    .innerJoin('User as su', (join) =>
      join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
    )
    .innerJoin('AssessmentItem as i', (join) =>
      join.onRef('i.tenantId', '=', 'e.tenantId').onRef('i.id', '=', 'e.itemId'),
    )
    .leftJoin('OrgNode as un', (join) =>
      join
        .onRef('un.tenantId', '=', 'bp.tenantId')
        .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
    )
    .where('e.tenantId', '=', tenantId)
    .where('e.batchId', '=', batchId)
    .where('e.source', 'in', [...OFFICE_SOURCES])
    .where('bp.status', '=', 'active')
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

/** how many people have something recorded on each question */
export const recordedPeople = (scope: OfficeScope) =>
  db
    .query((k) =>
      recordsIn(k, scope)
        .select(({ fn }) => [
          'e.itemId as itemId',
          fn.count<string>('e.participantId').distinct().as('people'),
        ])
        .where('e.status', '<>', 'voided')
        .groupBy('e.itemId')
        .execute(),
    )
    .pipe(
      Effect.map((rows) => new Map(rows.map((row) => [row.itemId, Number(row.people)] as const))),
    )

export interface RevokedSought {
  readonly itemId: string | null
  readonly under: readonly string[] | null
  readonly search: string
}

/** the ones the office took back itself: one that went with its question is with the question */
const revokedIn = (k: Query, scope: OfficeScope, { itemId, under, search }: RevokedSought) =>
  recordsIn(k, scope)
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom('EntryEvent as ev')
          .select('ev.createdAt as at')
          .whereRef('ev.tenantId', '=', 'e.tenantId')
          .whereRef('ev.entryId', '=', 'e.id')
          .where('ev.kind', '=', 'voided-by-staff')
          .orderBy('ev.createdAt', 'desc')
          .limit(1)
          .as('back'),
      (join) => join.onTrue(),
    )
    .where('e.status', '=', 'voided')
    .$if(itemId !== null, (query) => query.where('e.itemId', '=', itemId!))
    .$if(under !== null, (query) =>
      query.where(sql<boolean>`bp.anchor_path = any(${under}::ltree[])`),
    )
    .$if(search !== '', (query) =>
      query.where((eb) =>
        eb.or([
          eb('su.displayName', 'ilike', likeContains(search)),
          eb('su.businessNo', 'ilike', likeContains(search)),
          eb('un.name', 'ilike', likeContains(search)),
          eb('i.title', 'ilike', likeContains(search)),
        ]),
      ),
    )

export const revokedCount = (scope: OfficeScope, sought: RevokedSought) =>
  db
    .query((k) =>
      revokedIn(k, scope, sought)
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ many }) => Number(many)))

/** how many of them are of people at each place of the round */
export const revokedPlaces = (scope: OfficeScope, sought: RevokedSought) =>
  db
    .query((k) =>
      revokedIn(k, scope, sought)
        .select((eb) => [
          eb.cast<string>('bp.anchorPath', 'text').as('place'),
          eb.fn.countAll<string>().as('many'),
        ])
        .groupBy('bp.anchorPath')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(({ place, many }) => ({ place, many: Number(many) }))))

/** a page of them, the latest first */
export const revokedPage = (
  scope: OfficeScope,
  sought: RevokedSought,
  { page, limit }: { readonly page: number; readonly limit: number },
) =>
  db.query(async (k) => {
    const { many } = await revokedIn(k, scope, sought)
      .select((eb) => eb.fn.countAll<string>().as('many'))
      .executeTakeFirstOrThrow()
    const total = Number(many)
    const window = pageWindow(page, limit, total)
    const rows = await revokedIn(k, scope, sought)
      .select('e.id as entryId')
      .orderBy('back.at', 'desc')
      .orderBy('un.path')
      .orderBy('su.businessNo')
      .orderBy('e.id')
      .limit(limit)
      .offset(window.offset)
      .execute()
    return { ids: rows.map(({ entryId }) => entryId), total, page: window.page }
  })
