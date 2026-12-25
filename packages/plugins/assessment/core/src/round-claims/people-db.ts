import { Effect } from 'effect'
import { sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { staffReachOver } from '../access/db.ts'
import { inWrittenOrder } from '../claims-table/planning.ts'
import { db, uuids } from '../db/sql.ts'
import type { Query } from '../review/rounds-db.ts'
import { claimsIn, type ClaimScope } from './claims-db.ts'

// Whose claims a round's are: found by a name or a number while somebody is
// still typing it, and named again where an address says whose are read.

export interface Claimant {
  readonly participantId: string
  readonly name: string
  readonly businessNo: string | null
  readonly unitName: string | null
}

type Round = Pick<ClaimScope, 'tenantId' | 'batchId' | 'reach'>

/** the people whose claims the reader reads, whether or not they are on the roster still */
const claimants = (k: Query, { tenantId, batchId, reach }: Round) =>
  k
    .selectFrom('BatchParticipant as bp')
    .innerJoin('User as su', (join) =>
      join.onRef('su.tenantId', '=', 'bp.tenantId').onRef('su.id', '=', 'bp.userId'),
    )
    .leftJoin('OrgNode as un', (join) =>
      join
        .onRef('un.tenantId', '=', 'bp.tenantId')
        .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
    )
    .select([
      'bp.id as participantId',
      'su.displayName as name',
      'su.businessNo',
      'un.name as unitName',
    ])
    .where('bp.tenantId', '=', tenantId)
    .where('bp.batchId', '=', batchId)
    .$if(reach !== undefined, (query) =>
      query.where((eb) =>
        staffReachOver({
          tenantId,
          batchId,
          userId: reach!.userId,
          permissionCode: reach!.permissionCode,
          anchorNodeId: eb.ref('bp.assessmentAnchorNodeId'),
          anchorPath: eb.ref('bp.anchorPath'),
        }),
      ),
    )

/** these people again, by their ids; whoever is not the reader's to read is left out */
export const claimantsBy = (round: Round, participantIds: readonly string[]) =>
  participantIds.length === 0
    ? Effect.succeed<readonly Claimant[]>([])
    : db
        .query((k) =>
          claimants(k, round)
            .where((eb) => eb('bp.id', '=', eb.fn.any(uuids(participantIds))))
            .execute(),
        )
        .pipe(
          Effect.map((rows): readonly Claimant[] =>
            participantIds.flatMap((id) => rows.find((row) => row.participantId === id) ?? []),
          ),
        )

/**
 * The people these words may mean, the closest first: the name or the number
 * itself, then what begins with them, then what holds them.
 */
export const claimantsFound = (
  round: Round,
  input: {
    readonly words: string
    /** chosen already, and not to be offered again */
    readonly besides: readonly string[]
    readonly limit: number
  },
) =>
  db
    .query((k) => {
      const words = input.words.toLowerCase()
      const holds = likeContains(input.words)
      const begins = holds.slice(1)
      return claimants(k, round)
        .select((eb) => eb.fn.countAll<string>().over().as('found'))
        .where('bp.status', '=', 'active')
        .where((eb) =>
          eb.or([eb('su.displayName', 'ilike', holds), eb('su.businessNo', 'ilike', holds)]),
        )
        .$if(input.besides.length > 0, (query) =>
          query.where('bp.id', 'not in', [...input.besides]),
        )
        .orderBy(
          sql`case
            when lower(su.display_name) = ${words} or lower(su.business_no) = ${words} then 0
            when su.display_name ilike ${begins} then 1
            when su.business_no ilike ${begins} then 2
            when su.display_name ilike ${holds} then 3
            else 4 end`,
        )
        .orderBy('un.sortOrder')
        .orderBy('un.name')
        .orderBy('su.businessNo')
        .orderBy('su.displayName')
        .orderBy('bp.id')
        .limit(input.limit)
        .execute()
    })
    .pipe(
      Effect.map((rows) => ({
        people: rows.map(({ found: _, ...person }): Claimant => person),
        found: Number(rows[0]?.found ?? 0),
      })),
    )

/** how many of the claims are of each of these people */
export const claimsOfEach = (scope: ClaimScope) =>
  db
    .query((k) =>
      claimsIn(k, scope)
        .select((eb) => ['e.participantId as participantId', eb.fn.countAll<string>().as('many')])
        .groupBy('e.participantId')
        .execute(),
    )
    .pipe(Effect.map((rows) => new Map(rows.map((row) => [row.participantId, Number(row.many)]))))

/** how many claims there are at all */
export const claimsAltogether = (scope: ClaimScope) =>
  db
    .query(async (k) => {
      await inWrittenOrder(k as never)
      return claimsIn(k, scope)
        .select((eb) => eb.fn.countAll<string>().as('many'))
        .executeTakeFirstOrThrow()
    })
    .pipe(Effect.map((row) => Number(row.many)))
