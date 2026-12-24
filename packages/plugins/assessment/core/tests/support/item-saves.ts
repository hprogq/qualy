import { randomUUID } from 'node:crypto'
import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import type { PhaseSpecInput } from '../../src/phase/plan.ts'
import { fixedScoring } from '../../src/scoring/configuration.ts'
import { Assessment } from '../../src/server/index.ts'
import { errorOf, one } from './round.ts'

// The configuration gauntlet, end to end: a question is created with its
// first revision, every later save appends the next one, and a save that
// cites missing machinery - or that live entries could not survive - is
// refused with each problem named.

export const tagOf = (exit: Exit.Exit<unknown, unknown>): string | undefined =>
  (errorOf<{ _tag?: string }>(exit) ?? {})._tag

export const seed = (slug: string) =>
  Effect.gen(function* () {
    const tenant = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`),
    ).id
    const orgType = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_types (tenant_id, name)
        values (${tenant}, 'College') returning id`),
    ).id
    const node = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, name, path, depth)
        values (${tenant}, ${orgType}, 'College', ${slug.replaceAll('-', '_')}, 0) returning id`),
    ).id
    const studentType = one<{ id: string }>(
      yield* runSql(sql`
        insert into user_types (tenant_id, code, name, placement_mode)
        values (${tenant}, 'student', 'Student', 'unrestricted') returning id`),
    ).id
    const admin = one<{ id: string }>(
      yield* runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${tenant}, 'Admin', ${studentType}, ${node}) returning id`),
    ).id
    const role = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
        values (${tenant}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
        returning id`),
    ).id
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id) values (${tenant}, ${admin}, ${role})`)
    const student = one<{ id: string }>(
      yield* runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${tenant}, 'Zhang San', ${studentType}, ${node}) returning id`),
    ).id
    const principal: Principal = { tenantId: tenant, userId: admin, sessionId: 's' }
    return { tenant, node, studentType, admin, student, principal }
  })

const phase = (over: Partial<PhaseSpecInput> & { phaseKey: string }): PhaseSpecInput => ({
  displayName: over.phaseKey,
  permissionProfile: [],
  ...over,
})

/** a draft batch with one group, ready to hold items */
export const draftBatch = (
  f: { tenant: string; node: string; studentType: string; principal: Principal },
  name: string,
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const batch = yield* assessment.createBatch(
      f.tenant,
      {
        name,
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
        import: { orgNodeIds: [f.node], userTypeIds: [f.studentType] },
      },
      f.principal,
    )
    yield* assessment.replacePlan(
      f.tenant,
      batch.id,
      { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
      f.principal,
    )
    const groups = yield* assessment.replaceScoreGroups(
      f.tenant,
      batch.id,
      {
        groups: [{ name: '文体', parentGroupId: null, cap: '10.00', floor: null }],
        expectedVersion: 1,
      },
      f.principal,
    )
    return { batch, groupId: groups.groups[0]!.id, groupsVersion: groups.version }
  })

export const studentConfig = (over: Partial<Record<string, unknown>> = {}) => ({
  entryChannels: ['participant'] as const,
  formConfig: { required: ['certificate'] },
  scoringConfig: fixedScoring('3.00'),
  reviewPolicy: {
    normal: {
      stages: [
        {
          id: 's1',
          selector: { kind: 'roleAt', nodeTypeId: randomUUID(), roleIds: [randomUUID()] },
          quorum: { type: 'any' },
        },
      ],
    },
    escalation: { stages: [] },
  },
  ...over,
})

/** the same question recorded by staff, with the escalation step its appeals walk */
export const recordedConfig = () => {
  const base = studentConfig()
  return {
    ...base,
    entryChannels: ['administrative'] as const,
    reviewPolicy: {
      ...base.reviewPolicy,
      escalation: {
        stages: [
          {
            id: 'a1',
            selector: { kind: 'roleAt', nodeTypeId: randomUUID(), roleIds: [randomUUID()] },
            quorum: { type: 'any' },
          },
        ],
      },
    },
  }
}
