import { Effect } from 'effect'
import { sql } from 'kysely'
import { db } from '../db/sql.ts'
import { reviewersAt } from './reviewers-db.ts'

// The units and the people behind the stages of a chain.

/**
 * The units of one level this round actually reaches, for a stage being
 * composed. Distinct because many participants share a unit, and drawn from
 * the frozen lineages rather than the live tree: the round judges people
 * where they stood when they joined it.
 */
export const stageNodesOf = (input: { tenantId: string; batchId: string; nodeTypeId: string }) =>
  db
    .query((k) =>
      sql<{ node_id: string; name: string; people: number }>`
        select step.node_id, n.name, count(*)::int people
        from batch_participants bp
        cross join lateral (
          select (element->>'nodeId')::uuid as node_id, element->>'nodeTypeId' as node_type_id
          from jsonb_array_elements(bp.anchor_lineage) as element
        ) as step
        join org_nodes n on n.tenant_id = bp.tenant_id and n.id = step.node_id
        where bp.tenant_id = ${input.tenantId}
          and bp.batch_id = ${input.batchId}
          and bp.status = 'active'
          and step.node_type_id = ${input.nodeTypeId}
        group by step.node_id, n.name
        order by n.name
      `.execute(k),
    )
    .pipe(
      Effect.map(({ rows }) =>
        rows.map((row) => ({
          id: String(row.node_id),
          name: String(row.name),
          people: row.people,
        })),
      ),
    )

/**
 * The nearest holder of one role along a frozen lineage, walking outward
 * from where the participant stood. This is the selector for roles that
 * genuinely inherit - a counsellor granted over a whole faculty answers for
 * everyone under it - and it is why `nearestRole` exists beside `roleAt`
 * (§14): the anchor is wherever the holder actually is, not a level named
 * in the configuration.
 */
export const nearestRoleNode = (input: {
  tenantId: string
  batchId: string
  roleId: string
  lineage: readonly { nodeId: string }[]
}) =>
  input.lineage.length === 0
    ? Effect.succeed(null)
    : db
        .query((k) =>
          sql<{ node_id: string; ord: number }>`
            select steps.node_id, steps.ord
            from unnest(${sql.val(`{${input.lineage.map((step) => step.nodeId).join(',')}}`)}::uuid[])
              with ordinality as steps(node_id, ord)
            where exists (
              select 1
              from role_grants rg
              join roles ro on ro.tenant_id = rg.tenant_id and ro.id = rg.role_id
              join users u on u.tenant_id = rg.tenant_id and u.id = rg.user_id
              where rg.tenant_id = ${input.tenantId}
                and rg.org_node_id = steps.node_id
                and rg.role_id = ${input.roleId}
                and rg.revoked_at is null
                and (rg.valid_from is null or rg.valid_from <= now())
                and (rg.valid_until is null or rg.valid_until > now())
                and ro.status = 'active'
                and u.enabled
                and (
                  rg.resource_namespace is null
                  or (
                    rg.resource_namespace = 'assessment'
                    and rg.resource_type = 'batch'
                    and rg.resource_id = ${input.batchId}
                  )
                )
            )
            order by steps.ord
            limit 1
          `.execute(k),
        )
        .pipe(Effect.map(({ rows }) => (rows[0] ? String(rows[0].node_id) : null)))

/** names for the units and roles a chain snapshot refers to by id */
export const chainNames = (input: {
  tenantId: string
  nodeIds: readonly string[]
  roleIds: readonly string[]
}) =>
  Effect.gen(function* () {
    const nodes =
      input.nodeIds.length === 0
        ? []
        : yield* db.query((k) =>
            k
              .selectFrom('OrgNode')
              .select(['id', 'name'])
              .where('tenantId', '=', input.tenantId)
              .where('id', 'in', [...new Set(input.nodeIds)])
              .execute(),
          )
    const roles =
      input.roleIds.length === 0
        ? []
        : yield* db.query((k) =>
            k
              .selectFrom('Role')
              .select(['id', 'name'])
              .where('tenantId', '=', input.tenantId)
              .where('id', 'in', [...new Set(input.roleIds)])
              .execute(),
          )
    return {
      nodes: new Map(nodes.map((row) => [row.id, row.name])),
      roles: new Map(roles.map((row) => [row.id, row.name])),
    }
  })

/**
 * The people a stage's roles are on right now, by name, for an explanation.
 * The round's own subject and author are required rather than optional: the
 * explanation answers the same question the queue and the decision endpoint
 * answer, and a stage that named somebody those two refuse would be
 * explaining a queue nobody has.
 */
export const holderNamesAt = (input: {
  tenantId: string
  batchId: string
  nodeId: string
  roleIds: readonly string[]
  subjectUserId: string
  actorId: string
}) =>
  Effect.gen(function* () {
    if (input.roleIds.length === 0) return [] as readonly string[]
    const ids = yield* reviewersAt({
      tenantId: input.tenantId,
      batchId: input.batchId,
      nodeId: input.nodeId,
      roleIds: input.roleIds,
      subjectUserId: input.subjectUserId,
      actorId: input.actorId,
    })
    if (ids.length === 0) return [] as readonly string[]
    const rows = yield* db.query((k) =>
      k
        .selectFrom('User')
        .select(['displayName'])
        .where('tenantId', '=', input.tenantId)
        .where('id', 'in', [...ids])
        .orderBy('displayName')
        .execute(),
    )
    const names: readonly string[] = rows.map((row) => row.displayName)
    return names
  })
