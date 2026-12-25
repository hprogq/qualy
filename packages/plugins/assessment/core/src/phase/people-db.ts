import { Effect } from 'effect'
import { sql } from 'kysely'
import { likeContains } from '@qualy/api-kit/schema'
import { db, uuids } from '../db/sql.ts'
import type { Query } from '../review/rounds-db.ts'
import { membersIn } from '../roster/table-db.ts'

// The people of a round, for a stage to be opened to some of them only.

interface Round {
  readonly tenantId: string
  readonly batchId: string
}

/** somebody on the roster, and where they stand on it */
export interface StagePerson {
  readonly participantId: string
  readonly name: string
  readonly businessNo: string | null
  readonly unitId: string
  readonly unitName: string | null
  /** the unit above theirs, as the round has it */
  readonly above: string | null
}

/** which of them somebody looks for */
export interface StagePeopleSought {
  /** whoever stands at this unit itself */
  readonly unitId?: string | undefined
  readonly search?: string | undefined
  readonly numbers?: readonly string[] | undefined
  /** the ones this stage is open to only */
  readonly phaseId?: string | undefined
}

const soughtIn = (k: Query, round: Round, sought: StagePeopleSought) => {
  const words = sought.search?.trim() ?? ''
  return membersIn(k, { ...round, reach: undefined }, 'active')
    .leftJoin('OrgNode as un', (join) =>
      join
        .onRef('un.tenantId', '=', 'bp.tenantId')
        .onRef('un.id', '=', 'bp.assessmentAnchorNodeId'),
    )
    .$if(sought.unitId !== undefined, (query) =>
      query.where('bp.assessmentAnchorNodeId', '=', sought.unitId!),
    )
    .$if(sought.numbers !== undefined, (query) =>
      query.where((eb) =>
        eb('su.businessNo', '=', eb.fn.any(sql<string[]>`${[...sought.numbers!]}::text[]`)),
      ),
    )
    .$if(sought.phaseId !== undefined, (query) =>
      query.where((eb) =>
        eb.exists(
          eb
            .selectFrom('PhaseParticipantScope as s')
            .select('s.participantId')
            .whereRef('s.tenantId', '=', 'bp.tenantId')
            .whereRef('s.participantId', '=', 'bp.id')
            .where('s.phaseId', '=', sought.phaseId!),
        ),
      ),
    )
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

/** the first of them, as their units stand, and how many there are */
export const stagePeople = (round: Round, sought: StagePeopleSought, limit: number) =>
  db.query(async (k) => {
    const { many } = await soughtIn(k, round, sought)
      .select((eb) => eb.fn.countAll<string>().as('many'))
      .executeTakeFirstOrThrow()
    const people: readonly StagePerson[] = await soughtIn(k, round, sought)
      .leftJoin('OrgNode as ab', (join) =>
        join
          .onRef('ab.tenantId', '=', 'bp.tenantId')
          .on(sql<boolean>`ab.id = (bp.anchor_lineage -> 1 ->> 'nodeId')::uuid`),
      )
      .select([
        'bp.id as participantId',
        'su.displayName as name',
        'su.businessNo',
        'bp.assessmentAnchorNodeId as unitId',
        'un.name as unitName',
        'ab.name as above',
      ])
      .orderBy('un.path')
      .orderBy('un.sortOrder')
      .orderBy('un.name')
      .orderBy('su.businessNo')
      .orderBy('su.displayName')
      .orderBy('bp.id')
      .limit(limit)
      .execute()
    return { people, many: Number(many) }
  })

/** everybody of these units, less a few, and whoever is named beside them */
export const chosenPeople = (
  { tenantId, batchId }: Round,
  chosen: {
    /** the places of the units taken with everybody below them */
    readonly places: readonly string[]
    /** the units of which only their own people are taken */
    readonly units: readonly string[]
    readonly except: readonly string[]
    readonly people: readonly string[]
  },
) =>
  db
    .query((k) =>
      membersIn(k, { tenantId, batchId, reach: undefined }, 'active')
        .select('bp.id')
        .where((eb) =>
          eb.or([
            eb('bp.id', '=', eb.fn.any(uuids(chosen.people))),
            eb.and([
              eb.or([
                sql<boolean>`bp.anchor_path = any(${chosen.places}::ltree[])`,
                eb('bp.assessmentAnchorNodeId', '=', eb.fn.any(uuids(chosen.units))),
              ]),
              eb.not(eb('bp.id', '=', eb.fn.any(uuids(chosen.except)))),
            ]),
          ]),
        )
        .orderBy('bp.id')
        .execute(),
    )
    .pipe(Effect.map((rows) => rows.map(({ id }) => id)))
