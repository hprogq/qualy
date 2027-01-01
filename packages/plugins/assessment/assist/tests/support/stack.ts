// The assembly the assist suites run against: the real assessment service
// with the evidence question kind and every calculator there is, the narrow
// faces assist consumes, and the formula library with a language made up for
// tests.

import { Regulations, type HeldClause } from '@qualy/plugin-assessment-basis/plugin'
import { CharterNotFound } from '@qualy/plugin-assessment-basis/errors'
import { Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { databaseFor, runSql } from '@qualy/plugin-database/testkit'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import type { Principal } from '@qualy/rbac-contract'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { entities as storageEntities } from '@qualy/plugin-storage/db'
import { entities as assessmentEntities } from '@qualy/plugin-assessment/db'
import { permissions as assessmentPermissions } from '@qualy/plugin-assessment/permissions'
import { assessmentActions } from '@qualy/plugin-assessment/actions'
import { configurationAccessLayer } from '@qualy/plugin-assessment/server/configuration-access'
import { itemCandidatesLayer } from '@qualy/plugin-assessment/server/item-candidates'
import { readingLayer, roundMakingLayer } from '@qualy/plugin-assessment/server/reading'
import {
  Assessment,
  assessmentTestLayer,
  constantDriver,
  type PhaseSpecInput,
} from '@qualy/plugin-assessment/testkit'
import { fixedScoring, HeldBack } from '@qualy/plugin-assessment/plugin'
import { PublicationReading } from '@qualy/plugin-assessment-publication/plugin'
import { evidenceDriver } from '@qualy/plugin-assessment-evidence/driver'
import {
  entities as assistantEntities,
  permissions as assistantPermissions,
  Decided,
} from '@qualy/plugin-assistant/testkit'
import { entities as llmEntities } from '@qualy/plugin-llm/db'
import { llmActions } from '@qualy/plugin-llm/actions'
import { permissions as llmPermissions } from '@qualy/plugin-llm/permissions'
import {
  formula1,
  formulaAuthoringPolicy,
  formulaTestLayer,
} from '@qualy/plugin-assessment-formula/testkit'
import { permissions as formulaPermissions } from '@qualy/plugin-assessment-formula/permissions'
import { formulaActions } from '@qualy/plugin-assessment-formula/actions'
import { entities as formulaEntities } from '@qualy/plugin-assessment-formula/db'

export const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!
export const rows = <T>(result: unknown) => (result as { rows: T[] }).rows

const closure = [
  ...assistantEntities,
  ...llmEntities,
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...auditEntities,
  ...storageEntities,
  ...assessmentEntities,
  ...formulaEntities,
] as const

const servicesFor = (url: string) =>
  booted(
    rbacLayer.pipe(
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'rbac', actions: accessActions },
                { owner: 'assessment', actions: assessmentActions },
                { owner: 'assessment-formula', actions: formulaActions },
                { owner: 'assistant', actions: [Decided] },
                { owner: 'llm', actions: llmActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(Layer.mergeAll(uiLayer, databaseFor(url, { entities: closure }))),
    ),
    {
      catalog: compileCatalog([
        { owner: 'rbac', permissions: rbacPermissions },
        { owner: 'assessment', permissions: assessmentPermissions },
        { owner: 'assistant', permissions: assistantPermissions },
        { owner: 'llm', permissions: llmPermissions },
        { owner: 'assessment-formula', permissions: formulaPermissions },
      ]),
    },
  )

/** what the questions of a suite go by, which the library would say */
export const heldBy = new Map<string, readonly HeldClause[]>()
const library = Layer.succeed(
  Regulations,
  Regulations.of({
    list: () => Effect.succeed({ items: [], total: 0, pages: 1 }),
    units: () => Effect.succeed([]),
    bringIn: () => Effect.fail(new CharterNotFound()),
    find: () => Effect.succeed([]),
    read: () => Effect.fail(new CharterNotFound()),
    // told by whoever keeps the library; what is sent is nobody's here
    toGoBy: (_, __, ids) =>
      Effect.succeed(ids.length === 0 ? null : { kept: { library: ids }, sent: {} }),
    ofQuestion: (_, itemId) => Effect.succeed(heldBy.get(itemId) ?? []),
    chosen: () => Effect.succeed([]),
  }),
)

/** nobody of a suite said no to anything */
const nobodyHeld = Layer.succeed(HeldBack, () => Effect.succeed(new Set<string>()))

/** and nothing of a suite was published */
const unpublished = Layer.succeed(PublicationReading, {
  list: () =>
    Effect.succeed({ items: [], total: 0, page: 1, timezone: 'Asia/Shanghai', publishes: true }),
  differences: () => Effect.succeed({ items: [], total: 0, page: 1 }),
})

/** the services of the product that the abilities are written on, with these questions and calculators */
export const stackFor = (url: string) =>
  Layer.mergeAll(
    itemCandidatesLayer,
    configurationAccessLayer,
    readingLayer,
    roundMakingLayer,
    nobodyHeld,
    unpublished,
    library,
  ).pipe(
    Layer.provideMerge(
      assessmentTestLayer({
        itemTypes: [evidenceDriver, constantDriver],
        calculators: [formula1],
        policies: [formulaAuthoringPolicy],
      }),
    ),
    Layer.provideMerge(formulaTestLayer),
    Layer.provideMerge(servicesFor(url)),
  )

const phase = (over: Partial<PhaseSpecInput> & { phaseKey: string }): PhaseSpecInput => ({
  displayName: over.phaseKey,
  permissionProfile: [],
  ...over,
})

/**
 * A tenant, its administrator and a bystander, and a round with two score
 * groups that has not begun. Unless it is to be empty there is one question
 * in it, reviewed by the two roles the round can ask.
 */
export const seed = (slug: string, options?: { readonly empty?: boolean }) =>
  Effect.gen(function* () {
    const t = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`),
    ).id
    const college = one<{ id: string }>(
      yield* runSql(
        sql`insert into org_types (tenant_id, name) values (${t}, 'College') returning id`,
      ),
    ).id
    const base = slug.replaceAll('-', '_')
    const root = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, name, path, depth)
        values (${t}, ${college}, 'Root', ${base}, 0) returning id`),
    ).id
    const collegeA = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
        values (${t}, ${college}, ${root}, 'College A', ${sql.raw(`'${base}.a'`)}, 1)
        returning id`),
    ).id
    const studentType = one<{ id: string }>(
      yield* runSql(sql`
        insert into user_types (tenant_id, code, name, placement_mode)
        values (${t}, 'student', 'Student', 'unrestricted') returning id`),
    ).id
    const person = (name: string, at: string) =>
      runSql(sql`
        insert into users (tenant_id, display_name, user_type_id, primary_org_node_id)
        values (${t}, ${name}, ${studentType}, ${at}) returning id`).pipe(
        Effect.map((result) => one<{ id: string }>(result).id),
      )
    const adminId = yield* person('Admin', root)
    const bystanderId = yield* person('Bystander', collegeA)
    const adminRole = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
        values (${t}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
        returning id`),
    ).id
    yield* runSql(
      sql`insert into role_grants (tenant_id, user_id, role_id) values (${t}, ${adminId}, ${adminRole})`,
    )
    const role = (code: string, name: string) =>
      runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${t}, ${code}, ${name}, 'org', 'active', 'allow-list') returning id`).pipe(
        Effect.map((result) => one<{ id: string }>(result).id),
      )
    const reviewerRole = yield* role('reviewer', '初审员')
    const arbiterRole = yield* role('arbiter', '负责人')
    const principal = (userId: string): Principal => ({ tenantId: t, userId, sessionId: 's' })
    const admin = principal(adminId)

    const assessment = yield* Assessment
    /** a round nobody has set up yet */
    const blankRound = (name: string) =>
      assessment.createBatch(
        t,
        {
          name,
          materialRange: { start: '2026-03-01', end: '2026-09-01' },
          import: { orgNodeIds: [collegeA], userTypeIds: [studentType] },
        },
        admin,
      )
    const batch = yield* blankRound(`${slug} batch`)
    yield* assessment.replacePlan(
      t,
      batch.id,
      { specs: [phase({ phaseKey: 'entry' }), phase({ phaseKey: 'archive' })] },
      admin,
    )
    // one paper, then its sections under it: a parent needs its id first
    const paper = yield* assessment.replaceScoreGroups(
      t,
      batch.id,
      {
        groups: [{ name: '综合素质测评', parentGroupId: null, cap: '100.00', floor: null }],
        expectedVersion: 1,
      },
      admin,
    )
    const paperGroup = paper.groups[0]!
    const groups = yield* assessment.replaceScoreGroups(
      t,
      batch.id,
      {
        groups: [
          {
            id: paperGroup.id,
            name: paperGroup.name,
            parentGroupId: null,
            cap: paperGroup.cap,
            floor: paperGroup.floor,
          },
          { name: '品德行为表现', parentGroupId: paperGroup.id, cap: '15.00', floor: null },
          { name: '文体表现', parentGroupId: paperGroup.id, cap: '10.00', floor: null },
        ],
        expectedVersion: paper.version,
      },
      admin,
    )
    const moral = groups.groups.find((group) => group.name === '品德行为表现')!.id
    const existing =
      options?.empty === true
        ? null
        : yield* assessment.createItem(
            t,
            batch.id,
            {
              itemType: 'evidence',
              title: '退役复学',
              scoreGroupId: moral,
              maxEntries: 1,
              config: {
                entryChannels: ['participant'],
                formConfig: { fields: [] },
                scoringConfig: fixedScoring('3'),
                reviewPolicy: {
                  normal: {
                    stages: [
                      {
                        id: 's1',
                        label: '初审',
                        selector: { kind: 'roleAt', nodeTypeId: college, roleIds: [reviewerRole] },
                        quorum: { type: 'any' },
                      },
                    ],
                  },
                  escalation: {
                    stages: [
                      {
                        id: 's2',
                        label: '复核',
                        selector: { kind: 'nearestRole', roleId: arbiterRole },
                        quorum: { type: 'any' },
                      },
                    ],
                  },
                },
              },
            },
            admin,
          )
    return {
      t,
      admin,
      bystander: principal(bystanderId),
      blankRound,
      batchId: batch.id,
      paperGroupId: paperGroup.id,
      moralGroupId: moral,
      sportsGroupId: groups.groups.find((group) => group.name === '文体表现')!.id,
      existingItemId: existing?.id ?? '',
    }
  })
