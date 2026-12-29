import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from '../db/sql.ts'
import type { UnitAbove } from './claim.ts'

// What a claim's reader needs and no page of this plugin shows in one place.

interface Placed {
  readonly kind: string | null
  readonly units: readonly UnitAbove[]
  readonly movedTo: readonly UnitAbove[] | null
}

/**
 * Where the round has somebody, and where they stand by now if that is
 * elsewhere: each as every unit above them, the outermost first, with what
 * kind of unit the institution calls it. A unit deleted since is left out;
 * what is not there any more cannot be written on anything either.
 */
export const placedAs = (tenantId: string, participantId: string) =>
  db
    .query((k) =>
      k
        .selectFrom('BatchParticipant as bp')
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'bp.tenantId').onRef('u.id', '=', 'bp.userId'),
        )
        .leftJoin('UserType as ut', (join) =>
          join.onRef('ut.tenantId', '=', 'bp.tenantId').onRef('ut.id', '=', 'bp.userTypeId'),
        )
        .select((eb) => [
          'ut.name as kind',
          // the frozen lineage runs from the unit up, so it is read backwards;
          // walking jsonb with its ordinality is PostgreSQL's own
          sql<readonly UnitAbove[]>`coalesce((
            select jsonb_agg(jsonb_build_object('name', n.name, 'kind', t.name) order by step.at desc)
            from jsonb_array_elements(${eb.ref('bp.anchorLineage')}) with ordinality as step(element, at)
            join org_nodes n on n.tenant_id = ${eb.ref('bp.tenantId')} and n.id = (step.element->>'nodeId')::uuid
            join org_types t on t.tenant_id = n.tenant_id and t.id = n.org_type_id
          ), '[]')`.as('units'),
          sql<readonly UnitAbove[] | null>`case
            when ${eb.ref('u.primaryOrgNodeId')} is null
              or ${eb.ref('u.primaryOrgNodeId')} = ${eb.ref('bp.assessmentAnchorNodeId')} then null
            else (
              select jsonb_agg(jsonb_build_object('name', n.name, 'kind', t.name) order by n.depth)
              from org_nodes here
              join org_nodes n on n.tenant_id = here.tenant_id and n.path @> here.path
              join org_types t on t.tenant_id = n.tenant_id and t.id = n.org_type_id
              where here.tenant_id = ${eb.ref('u.tenantId')} and here.id = ${eb.ref('u.primaryOrgNodeId')}
            )
          end`.as('movedTo'),
        ])
        .where('bp.tenantId', '=', tenantId)
        .where('bp.id', '=', participantId)
        .executeTakeFirst(),
    )
    .pipe(
      Effect.map((row): Placed => ({
        kind: row?.kind ?? null,
        units: row?.units ?? [],
        movedTo: row?.movedTo ?? null,
      })),
    )

/** what a reviewer or a claimant said in words, on any round of a claim, oldest first */
export const wordsOnClaim = (tenantId: string, entryId: string) =>
  db.query((k) =>
    k
      .selectFrom('ReviewEvent as re')
      .innerJoin('ReviewInstance as ri', (join) =>
        join.onRef('ri.tenantId', '=', 're.tenantId').onRef('ri.id', '=', 're.reviewInstanceId'),
      )
      .select([
        're.id',
        're.kind',
        're.reason',
        're.comment',
        're.reviewInstanceId as instanceId',
        'ri.roundNo',
      ])
      .where('re.tenantId', '=', tenantId)
      .where('ri.entryId', '=', entryId)
      .where((w) => w.or([w('re.comment', 'is not', null), w('re.reason', 'is not', null)]))
      .orderBy('ri.roundNo')
      .orderBy('re.createdAt')
      .orderBy('re.id')
      .execute(),
  )

/** the open rounds of a tenant, oldest first, from one of them on */
export const openRounds = (
  tenantId: string,
  filter: {
    readonly batchId?: string
    readonly itemId?: string
    readonly subjectUserId?: string
    readonly after?: string
    readonly limit: number
  },
) =>
  db.query((k) =>
    k
      .selectFrom('ReviewInstance as ri')
      .innerJoin('Entry as e', (join) =>
        join.onRef('e.tenantId', '=', 'ri.tenantId').onRef('e.id', '=', 'ri.entryId'),
      )
      .innerJoin('BatchParticipant as bp', (join) =>
        join.onRef('bp.tenantId', '=', 'e.tenantId').onRef('bp.id', '=', 'e.participantId'),
      )
      .select([
        'ri.id as instanceId',
        'e.batchId',
        'e.id as entryId',
        'e.itemId',
        'bp.userId as subjectUserId',
      ])
      .where('ri.tenantId', '=', tenantId)
      .where('ri.state', '<>', 'completed')
      .$if(filter.batchId !== undefined, (q) => q.where('e.batchId', '=', filter.batchId!))
      .$if(filter.itemId !== undefined, (q) => q.where('e.itemId', '=', filter.itemId!))
      .$if(filter.subjectUserId !== undefined, (q) =>
        q.where('bp.userId', '=', filter.subjectUserId!),
      )
      .$if(filter.after !== undefined, (q) => q.where('ri.id', '>', filter.after!))
      .orderBy('ri.id')
      .limit(filter.limit)
      .execute(),
  )
