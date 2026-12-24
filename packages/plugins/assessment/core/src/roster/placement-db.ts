import { Effect } from 'effect'
import { type RawBuilder, sql } from 'kysely'
import { db } from '../db/sql.ts'

// Where a round holds somebody to stand, beside where they stand now.

//
// A placement is compared as one line of text, built the same way from a
// frozen row and from where the person stands now: the unit, its path, each
// level from the unit up to the root with its type, and the kind of person.
// Names are left out on purpose - a class renamed has not moved anybody -
// and the path and lineage are in, because a class moved whole to another
// college keeps its id and still changes whose it is. Both sides are built
// in sql so the list, a row's mark and the write that settles it all ask the
// same question.

/** where the round has a participant, as a line of text */
const frozenPlacement = (participant: string) => sql<string>`(
  ${sql.ref(`${participant}.assessment_anchor_node_id`)}::text || '|'
  || ${sql.ref(`${participant}.anchor_path`)}::text || '|'
  || coalesce((
       select string_agg((step.value->>'nodeId') || ':' || coalesce(step.value->>'nodeTypeId', ''),
                         ',' order by step.at)
         from jsonb_array_elements(${sql.ref(`${participant}.anchor_lineage`)})
              with ordinality as step(value, at)
     ), '')
  || '|' || ${sql.ref(`${participant}.user_type_id`)}::text
)`

/** where the organization has a person now, as the same line of text */
const livePlacement = (user: string, node: string) => sql<string>`(
  ${sql.ref(`${node}.id`)}::text || '|'
  || ${sql.ref(`${node}.path`)}::text || '|'
  || coalesce((
       select string_agg(a.id::text || ':' || coalesce(a.org_type_id::text, ''),
                         ',' order by a.depth desc)
         from org_nodes a
        where a.tenant_id = ${sql.ref(`${node}.tenant_id`)} and a.path @> ${sql.ref(`${node}.path`)}
     ), '')
  || '|' || ${sql.ref(`${user}.user_type_id`)}::text
)`

const fingerprintOf = (text: RawBuilder<string>) =>
  sql<string>`encode(sha256(convert_to(${text}, 'UTF8')), 'hex')`

/**
 * Whether the organization still has a member where the round does.
 *
 * `current` when it does, or when the difference is one somebody already
 * decided about; `changed` when it has them somewhere nobody has looked at
 * yet; `unavailable` when it has them nowhere - deleted, disabled, or
 * standing in no unit - and there is nothing to sync to.
 */
export type PlacementStanding = 'current' | 'changed' | 'unavailable'

export const placementStanding = (participant: string) => sql<PlacementStanding>`coalesce((
  select case
           when live.fingerprint = ${fingerprintOf(frozenPlacement(participant))} then 'current'
           when live.fingerprint = ${sql.ref(`${participant}.reconciled_org_state_hash`)} then 'current'
           else 'changed'
         end
    from (
      select ${fingerprintOf(livePlacement('lu', 'ln'))} as fingerprint
        from users lu
        join org_nodes ln on ln.tenant_id = lu.tenant_id and ln.id = lu.primary_org_node_id
       where lu.tenant_id = ${sql.ref(`${participant}.tenant_id`)}
         and lu.id = ${sql.ref(`${participant}.user_id`)}
         and lu.deleted_at is null
         and lu.enabled
    ) live
), 'unavailable')`

/** one level of a placement's lineage, from the unit up */
export interface PlacementStep {
  readonly nodeId: string
  readonly nodeTypeId: string | null
}

/** a placement as the round froze it or as the organization has it */
export interface PlacementSnapshot {
  readonly nodeId: string
  readonly path: string
  readonly lineage: readonly PlacementStep[]
  readonly userTypeId: string
}

export interface PlacementRow {
  readonly participantId: string
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  readonly frozen: PlacementSnapshot
  /** why there is no placement to sync to, when there is none */
  readonly unavailable: 'gone' | 'disabled' | 'unplaced' | null
  readonly live: PlacementSnapshot | null
  readonly liveFingerprint: string | null
  readonly frozenFingerprint: string
  readonly reconciledFingerprint: string | null
}

const stepsOf = (value: unknown): PlacementStep[] =>
  ((value ?? []) as Record<string, unknown>[]).map((step) => ({
    nodeId: String(step.nodeId),
    nodeTypeId: step.nodeTypeId == null ? null : String(step.nodeTypeId),
  }))

/**
 * The members of a round with where it has them and where the organization
 * has them, either every member whose placement needs a decision or the
 * members named.
 *
 * Named members come back whatever their standing: a decision is checked
 * against what holds when it is made, not against the list it was made from.
 */
export const participantPlacements = (
  tenantId: string,
  batchId: string,
  only?: readonly string[],
) =>
  db
    .query((k) => {
      const placements = k
        .selectFrom('BatchParticipant as p')
        .innerJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'p.tenantId').onRef('u.id', '=', 'p.userId'),
        )
        .leftJoin('OrgNode as n', (join) =>
          join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
        )
        .select((eb) => [
          'p.id as participantId',
          // Aliased one by one, and never with a BatchParticipant property's
          // name: the entity naming reads this derived table as that entity,
          // so an outer reference spelled like one of its properties is
          // rewritten to the column's snake_case name (docs/notes/kysely.md)
          'p.userId as userId',
          'u.displayName as displayName',
          'u.businessNo as businessNo',
          'p.assessmentAnchorNodeId as frozenNodeId',
          eb.cast<string>('p.anchorPath', 'text').as('frozenPath'),
          'p.anchorLineage as frozenLineage',
          'p.userTypeId as frozenTypeId',
          eb
            .case()
            .when('u.deletedAt', 'is not', null)
            .then('gone' as const)
            .when('u.enabled', '=', false)
            .then('disabled' as const)
            .when('n.id', 'is', null)
            .then('unplaced' as const)
            .end()
            .as('unavailable'),
          'n.id as liveNodeId',
          eb.cast<string | null>('n.path', 'text').as('livePath'),
          'u.userTypeId as liveTypeId',
          // the unit's ancestry from the unit up, as the organization has it
          // now; ltree containment and jsonb assembly are PostgreSQL's own
          sql<unknown>`(select jsonb_agg(jsonb_build_object('nodeId', a.id, 'nodeTypeId', a.org_type_id)
                                order by a.depth desc)
                 from org_nodes a
                where ${eb.ref('n.id')} is not null and a.tenant_id = ${eb.ref('n.tenantId')}
                  and a.path @> ${eb.ref('n.path')})`.as('liveLineage'),
          eb
            .case()
            .when('n.id', 'is', null)
            .then(eb.val<string | null>(null))
            .else(fingerprintOf(livePlacement('u', 'n')))
            .end()
            .as('liveFingerprint'),
          fingerprintOf(frozenPlacement('p')).as('frozenFingerprint'),
          'p.reconciledOrgStateHash as reconciledHash',
        ])
        .where('p.tenantId', '=', tenantId)
        .where('p.batchId', '=', batchId)
        .where('p.status', '=', 'active')
        .$if(only !== undefined, (q) => q.where('p.id', 'in', [...(only ?? [])]))
      return (
        k
          .selectFrom(placements.as('placements'))
          .selectAll()
          // the members whose placement needs a decision, unless named
          .$if(only === undefined, (q) =>
            q.where((eb) =>
              eb.or([
                eb('unavailable', 'is not', null),
                eb.and([
                  eb('liveFingerprint', '<>', eb.ref('frozenFingerprint')),
                  eb('liveFingerprint', 'is distinct from', eb.ref('reconciledHash')),
                ]),
              ]),
            ),
          )
          .orderBy('businessNo', (order) => order.asc().nullsLast())
          .orderBy('displayName')
          .orderBy('participantId')
          .execute()
      )
    })
    .pipe(
      Effect.map((rows) =>
        rows.map((row): PlacementRow => ({
          participantId: row.participantId,
          userId: row.userId,
          displayName: row.displayName,
          businessNo: row.businessNo ?? null,
          frozen: {
            nodeId: row.frozenNodeId,
            path: row.frozenPath,
            lineage: stepsOf(row.frozenLineage),
            userTypeId: row.frozenTypeId,
          },
          unavailable: row.unavailable ?? null,
          // a live person always has a unit, its path and a type (users'
          // check constraint); only a deleted one detaches them, and that one
          // is unavailable above
          live:
            row.unavailable != null ||
            row.liveNodeId == null ||
            row.livePath == null ||
            row.liveTypeId == null
              ? null
              : {
                  nodeId: row.liveNodeId,
                  path: row.livePath,
                  lineage: stepsOf(row.liveLineage),
                  userTypeId: row.liveTypeId,
                },
          liveFingerprint: row.liveFingerprint ?? null,
          frozenFingerprint: row.frozenFingerprint,
          reconciledFingerprint: row.reconciledHash ?? null,
        })),
      ),
    )

/**
 * Takes the organization's placement of one member, if it is still the one
 * that was looked at.
 *
 * The fingerprint is part of the statement: somebody moved again between
 * the preview and the press is not written to, and the caller sees no row.
 */
export const syncParticipantPlacement = (
  tenantId: string,
  batchId: string,
  participantId: string,
  observed: string,
) =>
  db
    .query((k) =>
      sql<{ id: string }>`
        update batch_participants p
           set assessment_anchor_node_id = n.id,
               anchor_path = n.path,
               anchor_lineage = (
                 select jsonb_agg(jsonb_build_object('nodeId', a.id, 'nodeTypeId', a.org_type_id)
                                  order by a.depth desc)
                   from org_nodes a
                  where a.tenant_id = n.tenant_id and a.path @> n.path),
               user_type_id = u.user_type_id,
               reconciled_org_state_hash = ${observed},
               updated_at = now()
          from users u
          join org_nodes n on n.tenant_id = u.tenant_id and n.id = u.primary_org_node_id
         where p.tenant_id = ${tenantId}::uuid
           and p.batch_id = ${batchId}::uuid
           and p.id = ${participantId}::uuid
           and p.status = 'active'
           and u.tenant_id = p.tenant_id
           and u.id = p.user_id
           and u.deleted_at is null
           and u.enabled
           and ${fingerprintOf(livePlacement('u', 'n'))} = ${observed}
        returning p.id
      `.execute(k),
    )
    .pipe(Effect.map((result) => result.rows.length > 0))

/**
 * Keeps the round's placement of one member while recording that the
 * organization's current one was looked at, if it is still that one.
 */
export const keepParticipantPlacement = (
  tenantId: string,
  batchId: string,
  participantId: string,
  observed: string,
) =>
  db
    .query((k) =>
      sql<{ id: string }>`
        update batch_participants p
           set reconciled_org_state_hash = ${observed},
               updated_at = now()
          from users u
          join org_nodes n on n.tenant_id = u.tenant_id and n.id = u.primary_org_node_id
         where p.tenant_id = ${tenantId}::uuid
           and p.batch_id = ${batchId}::uuid
           and p.id = ${participantId}::uuid
           and p.status = 'active'
           and u.tenant_id = p.tenant_id
           and u.id = p.user_id
           and u.deleted_at is null
           and u.enabled
           and ${fingerprintOf(livePlacement('u', 'n'))} = ${observed}
        returning p.id
      `.execute(k),
    )
    .pipe(Effect.map((result) => result.rows.length > 0))
