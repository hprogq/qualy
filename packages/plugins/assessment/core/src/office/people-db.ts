import { Effect } from 'effect'
import { sql } from 'kysely'
import { likeContains, pageWindow } from '@qualy/api-kit/schema'
import { staffReachOver } from '../access/db.ts'
import { db, uuids } from '../db/sql.ts'
import { type HeldEntries, PARTICIPANT_SOURCES } from '../entry/limit.ts'
import type { Query } from '../review/rounds-db.ts'
import { OFFICE_SOURCES } from '../round-claims/claims-db.ts'
import type { OfficeScope } from './asking.ts'

// The people of a round the office may record on, and what each of them has
// already: on the question somebody is about to record on, and in all.

/** somebody on the roster, and what they hold of one question */
export interface OfficePerson {
  readonly participantId: string
  readonly userId: string
  readonly name: string
  readonly businessNo: string | null
  readonly unitId: string
  readonly unitName: string | null
  /** the unit above theirs, as the round has it */
  readonly above: string | null
  /** what the office recorded for them on it that still stands */
  readonly recorded: number
  readonly held: HeldEntries
}

/** which of them somebody looks for */
export interface PeopleSought {
  /** the places of a unit and of every unit below it */
  readonly under?: readonly string[] | null | undefined
  /** only whoever stands at this unit itself */
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly numbers?: readonly string[] | undefined
  /** only those nothing stands recorded for */
  readonly open?: boolean | undefined
}

/** the claims of a round that count against somebody's limits, person by person */
const heldIn = (k: Query, { tenantId, batchId }: OfficeScope, itemId: string) =>
  k
    .selectFrom('Entry as h')
    .select(({ fn, eb }) => [
      'h.participantId as who',
      fn.countAll<string>().filterWhere('h.itemId', '=', itemId).as('onItem'),
      fn
        .countAll<string>()
        .filterWhere(
          eb.and([eb('h.itemId', '=', itemId), eb('h.source', 'in', [...OFFICE_SOURCES])]),
        )
        .as('recorded'),
      fn
        .countAll<string>()
        .filterWhere('h.source', 'in', [...PARTICIPANT_SOURCES])
        .as('participant'),
      fn
        .countAll<string>()
        .filterWhere('h.source', 'not in', [...PARTICIPANT_SOURCES])
        .as('administrative'),
    ])
    .where('h.tenantId', '=', tenantId)
    .where('h.batchId', '=', batchId)
    .where('h.status', '<>', 'voided')
    .groupBy('h.participantId')

const peopleIn = (k: Query, scope: OfficeScope, itemId: string, sought: PeopleSought) => {
  const { tenantId, batchId, reach } = scope
  const { under, unitId, numbers, open } = sought
  const words = sought.search?.trim() ?? ''
  return k
    .selectFrom('BatchParticipant as bp')
    .innerJoin('User as su', (join) =>
      join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
    )
    .leftJoin('OrgNode as un', (join) =>
      join
        .onRef('un.tenantId', '=', 'bp.tenantId')
        .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
    )
    .leftJoin(heldIn(k, scope, itemId).as('held'), (join) => join.onRef('held.who', '=', 'bp.id'))
    .where('bp.tenantId', '=', tenantId)
    .where('bp.batchId', '=', batchId)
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
    .$if(open === true, (query) => query.where(sql<boolean>`coalesce(held.recorded, 0) = 0`))
    .$if(under != null, (query) =>
      query.where(sql<boolean>`bp.anchor_path = any(${under ?? []}::ltree[])`),
    )
    .$if(unitId !== undefined, (query) => query.where('bp.assessmentAnchorNodeId', '=', unitId!))
    .$if(numbers !== undefined, (query) => query.where('su.businessNo', 'in', [...numbers!]))
    .$if(words !== '', (query) =>
      query.where((eb) =>
        eb.or([
          eb('su.displayName', 'ilike', likeContains(words)),
          eb('su.businessNo', 'ilike', likeContains(words)),
          eb('un.name', 'ilike', likeContains(words)),
        ]),
      ),
    )
}

const told = (query: ReturnType<typeof peopleIn>) =>
  query
    .leftJoin('OrgNode as ab', (join) =>
      join
        .onRef('ab.tenantId', '=', 'bp.tenantId')
        .on(sql<boolean>`ab.id = (bp.anchor_lineage -> 1 ->> 'nodeId')::uuid`),
    )
    .select([
      'bp.id as participantId',
      'bp.userId',
      'su.displayName as name',
      'su.businessNo',
      'bp.assessmentAnchorNodeId as unitId',
      'un.name as unitName',
      'ab.name as above',
      'held.onItem',
      'held.recorded',
      'held.participant',
      'held.administrative',
    ])
    .orderBy('un.path')
    .orderBy('un.sortOrder')
    .orderBy('un.name')
    .orderBy('su.businessNo')
    .orderBy('su.displayName')
    .orderBy('bp.id')

type Told = Awaited<ReturnType<ReturnType<typeof told>['execute']>>[number]
const personOf = (row: Told): OfficePerson => ({
  participantId: row.participantId,
  userId: row.userId,
  name: row.name,
  businessNo: row.businessNo,
  unitId: row.unitId,
  unitName: row.unitName,
  above: row.above,
  recorded: Number(row.recorded ?? 0),
  held: {
    onItem: Number(row.onItem ?? 0),
    inRound: {
      participant: Number(row.participant ?? 0),
      administrative: Number(row.administrative ?? 0),
    },
  },
})

/** a page of these people, as their units stand */
export const officePeoplePage = (
  scope: OfficeScope,
  itemId: string,
  sought: PeopleSought,
  { page, limit }: { readonly page: number; readonly limit: number },
) =>
  db.query(async (k) => {
    const { many } = await peopleIn(k, scope, itemId, sought)
      .select((eb) => eb.fn.countAll<string>().as('many'))
      .executeTakeFirstOrThrow()
    const total = Number(many)
    const window = pageWindow(page, limit, total)
    const rows = await told(peopleIn(k, scope, itemId, sought))
      .limit(limit)
      .offset(window.offset)
      .execute()
    return { items: rows.map(personOf), total, page: window.page }
  })

/** how many of them there are */
export const officePeopleCount = (scope: OfficeScope, itemId: string, sought: PeopleSought) =>
  db
    .query((k) =>
      peopleIn(k, scope, itemId, sought)
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ many }) => Number(many)))

/** how many of them stand at each place of the round */
export const officePeoplePlaces = (scope: OfficeScope, itemId: string, sought: PeopleSought) =>
  db
    .query((k) =>
      peopleIn(k, scope, itemId, sought)
        .select((eb) => [
          eb.cast<string>('bp.anchorPath', 'text').as('place'),
          eb.fn.countAll<string>().as('many'),
        ])
        .groupBy('bp.anchorPath')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(({ place, many }) => ({ place, many: Number(many) }))))

/** everybody of them, with no more than is needed to tell whether they can be recorded on */
export const officeStands = (scope: OfficeScope, itemId: string, among?: readonly string[]) =>
  db
    .query((k) =>
      peopleIn(k, scope, itemId, {})
        .select([
          'bp.id as participantId',
          'bp.userId',
          'bp.assessmentAnchorNodeId as unitId',
          'held.onItem',
          'held.participant',
          'held.administrative',
        ])
        .select((eb) => eb.cast<string>('bp.anchorPath', 'text').as('place'))
        .$if(among !== undefined, (query) =>
          query.where((eb) => eb('bp.id', '=', eb.fn.any(uuids(among!)))),
        )
        .orderBy('bp.id')
        .execute(),
    )
    .pipe(
      Effect.map((rows) =>
        rows.map((row) => ({
          participantId: row.participantId,
          userId: row.userId,
          unitId: row.unitId,
          place: row.place,
          held: {
            onItem: Number(row.onItem ?? 0),
            inRound: {
              participant: Number(row.participant ?? 0),
              administrative: Number(row.administrative ?? 0),
            },
          } satisfies HeldEntries,
        })),
      ),
    )

/** how many people of the round the office may record on at all */
export const officeReachCount = ({ tenantId, batchId, reach }: OfficeScope) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant as bp')
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .where('bp.tenantId', '=', tenantId)
        .where('bp.batchId', '=', batchId)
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
        .executeTakeFirstOrThrow(),
    )
    .pipe(Effect.map(({ many }) => Number(many)))
