import { inspect } from 'node:util'
import { TenantSettings } from '@qualy/settings-contract/effect'
import { sql } from 'kysely'
import { Effect, Exit, Layer, ManagedRuntime } from 'effect'
import { afterAll } from 'vitest'
import { databaseFor, releaseBeforeDrop, runSql } from '@qualy/plugin-database/testkit'
import { assembledLayer } from '@qualy/api-kit/assembled'
import { uiLayer } from '@qualy/plugin-ui-registry/server/registry'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import { entities as rbacEntities } from '@qualy/plugin-rbac/db'
import { serviceLayer as rbacLayer } from '@qualy/plugin-rbac/server'
import { serviceLayer as auditLayer } from '@qualy/plugin-audit/server'
import { entities as auditEntities } from '@qualy/plugin-audit/db'
import { AuditActionCatalog } from '@qualy/audit-contract/effect'
import { compileActionCatalog } from '@qualy/audit-contract/plugin'
import { accessActions } from '@qualy/plugin-rbac/actions'
import { assessmentActions } from '../../src/actions.ts'
import { permissions as rbacPermissions } from '@qualy/plugin-rbac/permissions'
import { booted } from '@qualy/rbac-contract/testkit'
import { compileCatalog } from '@qualy/rbac-contract/plugin'
import type { ActivePermission, Principal } from '@qualy/rbac-contract'
import { Rbac } from '@qualy/rbac-contract/effect'
import type { DatabaseNotifications, Orm } from '@qualy/plugin-database/server'
import { Storage } from '@qualy/plugin-storage/server/service'
import { memoryBackend, storageOver } from '@qualy/plugin-storage/testkit'
import { entities as storageEntities } from '@qualy/plugin-storage/db'
import { entities } from '../../src/db/entities.ts'
import type { ScoringConfigurationDraft } from '../../src/scoring/authoring.ts'
import type { ScoringConfiguration } from '../../src/scoring/configuration.ts'
import { semanticPlanBody } from '../../src/scoring/plan.ts'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { permissions as assessmentPermissions } from '../../src/permissions.ts'
import { Assessment, serviceLayer } from '../../src/server/index.ts'
import type { PhaseSpecInput } from '../../src/phase/plan.ts'
import type { BatchMethods } from '../../src/batch/service.ts'
import type { ReviewDecisionInput } from '../../src/review/views.ts'
import type { ReviewMethods } from '../../src/review/service.ts'
import { DEFAULT_RESPONSE_TERMS, type ResponseWithin } from '../../src/review/terms.ts'
import { copiesLayer } from './copies.ts'
import { catalogLayers, scoringAuthoringPolicyLayer, scoringRuntimeLayer } from './catalogs.ts'
import {
  type Adviser,
  Advisers,
  type AssessmentClaims,
  BasisCatalog,
  type BasisText,
  type KeptRoundCatalog,
  QuestionNews,
  type QuestionNewsOf,
  type QuestionPartKeeper,
  QuestionPartRefused,
  QuestionParts,
  type QuestionPartWriter,
  QuestionPartWriters,
  ScoringAuthoringPolicyCatalog,
  ScoringRuntimeCatalog,
  AssessmentRoundHistory,
} from '../../src/plugin.ts'
import { roundHistoryLayer } from '../../src/history/service.ts'
import { claimsLayer } from '../../src/advice/reading.ts'
import { fixedScoring } from '../../src/scoring/configuration.ts'
import { schedulePhase } from '../../src/testkit.ts'

// The round every policy suite stands in: two colleges, two classes, a
// student and their neighbours, a reviewer holding the review role at
// exactly one class, and a recorder whose accepted authority covers one
// college. Exported so the entry and review suites attack the same world.

const catalog: readonly ActivePermission[] = compileCatalog([
  { owner: 'rbac', permissions: rbacPermissions },
  { owner: 'assessment', permissions: assessmentPermissions },
])

const closure = [
  ...orgEntities,
  ...authEntities,
  ...rbacEntities,
  ...storageEntities,
  ...entities,
  ...auditEntities,
] as const

export const backend = memoryBackend()

/** what the assessment service stands on: rbac, audit and a database with every table */
export const servicesFor = (url: string) =>
  booted(
    rbacLayer.pipe(
      // the writer the audited services record through, on the same database
      Layer.provideMerge(
        auditLayer.pipe(
          Layer.provide(
            Layer.succeed(
              AuditActionCatalog,
              compileActionCatalog([
                { owner: 'rbac', actions: accessActions },
                { owner: 'assessment', actions: assessmentActions },
              ]),
            ),
          ),
        ),
      ),
      Layer.provideMerge(Layer.mergeAll(uiLayer, databaseFor(url, { entities: closure }))),
    ),
    { catalog },
  )

/** what became of something a question goes by, by the question's id */
export const newsOf = new Map<string, readonly QuestionNewsOf[]>()

/** what somebody else keeps of a question: a few words, by the question's id */
export const notesOf = new Map<string, string>()

const notes: QuestionPartKeeper & QuestionPartWriter = {
  key: 'notes',
  held: ({ itemId }) => Effect.sync(() => notesOf.get(itemId) ?? null),
  again: (held) => held,
  put: ({ itemId }, _as, sent) =>
    typeof sent === 'string'
      ? Effect.sync(() => void notesOf.set(itemId, sent))
      : Effect.fail(new QuestionPartRefused({ issues: [{ path: 'text', reason: 'not-words' }] })),
}

export const stack = (url: string) => {
  const services = servicesFor(url)
  const storage = storageOver(backend).pipe(Layer.provide(services))
  // the runtime bindings, exactly as the host wires them: over the running
  // services and the prepared catalogs, registering the scoring boot hook
  // into the same registry (the barrier that RUNS hooks is the host's, and
  // these suites do not boot one)
  const runtimeCatalog = Layer.mergeAll(scoringRuntimeLayer, scoringAuthoringPolicyLayer).pipe(
    Layer.provideMerge(copiesLayer),
    Layer.provideMerge(Layer.succeed(Advisers, [adviser])),
    Layer.provideMerge(
      Layer.merge(
        Layer.succeed(QuestionParts, QuestionParts.of_([notes])),
        Layer.succeed(QuestionPartWriters, QuestionPartWriters.of_(new Map([['notes', notes]]))),
      ),
    ),
    Layer.provideMerge(
      Layer.succeed(
        QuestionNews,
        QuestionNews.of({ of: () => Effect.sync(() => new Map(newsOf)) }),
      ),
    ),
    Layer.provideMerge(
      Layer.succeed(
        BasisCatalog,
        BasisCatalog.of({
          of: (_tenantId, batchId, itemId) =>
            Effect.succeed(judgedBy.get(itemId) ?? judgedBy.get(batchId) ?? []),
        }),
      ),
    ),
    Layer.provide(services),
    Layer.provide(catalogLayers),
    Layer.provide(assembledLayer),
  ) as Layer.Layer<
    | ScoringRuntimeCatalog
    | ScoringAuthoringPolicyCatalog
    | KeptRoundCatalog
    | Advisers
    | BasisCatalog
    | QuestionNews
    | QuestionParts
    | QuestionPartWriters
  >
  return Layer.mergeAll(serviceLayer, roundHistoryLayer, claimsLayer).pipe(
    Layer.provideMerge(storage),
    // the tenant's words, as the host provides them: this harness answers
    // with a word of its own so a suite can see the term reach a workbook
    Layer.provide(
      Layer.succeed(
        TenantSettings,
        TenantSettings.of({
          resolveTerm: (_tenantId, _term, locale) =>
            Effect.succeed(locale === 'zh-CN' ? '统一编号' : 'Student or staff ID'),
        }),
      ),
    ),
    Layer.provideMerge(services),
    Layer.provide(catalogLayers),
    // the barrier the service checks the stored plans at; running it is the
    // host's, and these suites do not boot one
    Layer.provide(assembledLayer),
    Layer.provideMerge(runtimeCatalog),
  )
}

export const run = <A, E>(url: string, effect: Effect.Effect<A, E, RunServices>) =>
  runtimeFor(url).runPromiseExit(effect)

// One running stack per scratch database for the whole file, not one per call.
//
// Each call used to build the stack again: an orm, a pool, the notification
// listener, and the permission catalog synced into the database, about 55
// statements and 125-150ms before the test's own first one. Measured on
// 2026-12-19: recognition.test.ts alone went from 11.7s to 7.5s. In a full
// run the saving is smaller (about 3% of the suite's CPU), since most of what
// it saves is waiting on round trips that other files overlap anyway.
// Every file still gets its own database and every case its own tenant, so
// what is shared is the services, which is how the application runs them.
const runtimes = new Map<string, ManagedRuntime.ManagedRuntime<RunServices, unknown>>()

type RunServices =
  | Assessment
  | AssessmentRoundHistory
  | Storage
  | Rbac
  | Orm
  | DatabaseNotifications
  | ScoringRuntimeCatalog
  | ScoringAuthoringPolicyCatalog
  | KeptRoundCatalog
  | Advisers
  | BasisCatalog
  | QuestionNews
  | QuestionParts
  | QuestionPartWriters
  | AssessmentClaims

/** what a suite wants a round or a question judged by besides its rule, by its id */
export const judgedBy = new Map<string, readonly BasisText[]>()

/** what a suite wants said to whoever judges; nothing, unless it says so */
export const advised: { of: Adviser['of']; wanted: string[] } = {
  of: () => Effect.succeed(null),
  wanted: [],
}
const adviser: Adviser = {
  of: (tenantId, instanceId, locale) => advised.of(tenantId, instanceId, locale),
  wanted: (_tenantId, instanceId) => Effect.sync(() => void advised.wanted.push(instanceId)),
}

const runtimeFor = (url: string) => {
  let runtime = runtimes.get(url)
  if (!runtime) {
    const made = ManagedRuntime.make(stack(url))
    runtimes.set(url, made)
    // released by the test context before it drops the database
    releaseBeforeDrop(url, async () => {
      runtimes.delete(url)
      await made.dispose()
    })
    runtime = made
  }
  return runtime
}

// a file that never disposes its context still leaves nothing running
afterAll(async () => {
  for (const runtime of runtimes.values()) await runtime.dispose()
  runtimes.clear()
})

export const ok = <A, E>(exit: Exit.Exit<A, E>): A => {
  if (Exit.isSuccess(exit)) return exit.value
  throw new Error(`expected success, got ${inspect(exit.cause, { depth: 10 })}`)
}

export const reasonsOf = (exit: Exit.Exit<unknown, unknown>): readonly { error?: unknown }[] =>
  Exit.isFailure(exit)
    ? ((exit.cause as { reasons?: readonly { error?: unknown }[] }).reasons ?? [])
    : []

export const errorOf = <T>(exit: Exit.Exit<unknown, unknown>): T | undefined =>
  reasonsOf(exit)
    .map((entry) => entry.error as T | undefined)
    .find((error) => error !== undefined)

export const refusalOf = (exit: Exit.Exit<unknown, unknown>) =>
  errorOf<{ _tag?: string; reason?: string }>(exit)

export const one = <T>(result: unknown) => (result as { rows: T[] }).rows[0]!

/** A legacy scenario acts on the stage that is current when its request starts. */
const currentReviewStage = (tenantId: string, instanceId: string) =>
  Effect.map(
    runSql<{ route: 'normal' | 'escalation'; stage_id: string }>(sql`
      select current_route as route, current_stage_id as stage_id from review_instances
      where tenant_id = ${tenantId} and id = ${instanceId}
    `),
    ({ rows }) => ({ route: rows[0]?.route ?? 'normal', stageId: rows[0]?.stage_id ?? '' }),
  )

export const decideReviewAtCurrentStage = (
  assessment: Pick<ReviewMethods, 'decideReview'>,
  tenantId: string,
  instanceId: string,
  input: Omit<ReviewDecisionInput, 'expectedStage'>,
  as: Principal,
) =>
  Effect.flatMap(currentReviewStage(tenantId, instanceId), (expectedStage) =>
    assessment.decideReview(
      tenantId,
      instanceId,
      { ...openReason(input.decision), ...input, expectedStage },
      as,
    ),
  )

/** what a suite about something else gives for a reason: the open one, which every round offers */
const openReason = (decision: ReviewDecisionInput['decision']): { readonly reasonId?: string } =>
  decision === 'reject'
    ? { reasonId: 'other' }
    : decision === 'escalate'
      ? { reasonId: 'escalate-other' }
      : {}

export const requestSupplementAtCurrentStage = (
  assessment: Pick<ReviewMethods, 'requestSupplement'>,
  tenantId: string,
  instanceId: string,
  input: Omit<Parameters<ReviewMethods['requestSupplement']>[2], 'expectedStage' | 'within'> & {
    readonly within?: ResponseWithin | null
  },
  as: Principal,
) =>
  Effect.flatMap(currentReviewStage(tenantId, instanceId), (expectedStage) =>
    assessment.requestSupplement(
      tenantId,
      instanceId,
      { within: THREE_DAYS, ...input, expectedStage },
      as,
    ),
  )

/**
 * A round that sets no deadlines, as every round was before there were any:
 * for what is about the stages and not about the time somebody is given.
 */
export const withoutDeadlines = (
  assessment: Pick<BatchMethods, 'updateBatch'>,
  tenantId: string,
  batchId: string,
  as: Principal,
) => assessment.updateBatch(tenantId, batchId, { responseTerms: null }, as)

/** what a suite about something else gives anybody to answer in: what a form starts on */
export const THREE_DAYS: ResponseWithin = { kind: 'days', days: DEFAULT_RESPONSE_TERMS.preset }

/** a question as the service hands it back, for what its scoring was stored as */
export interface StoredQuestion {
  readonly currentRevision: { readonly scoringConfig: unknown } | null
}

/** the identities a save minted, by the parameter each determination feeds */
export const determinationIds = (question: StoredQuestion): Readonly<Record<string, string>> => {
  const { bindings } = question.currentRevision!.scoringConfig as ScoringConfiguration
  return Object.fromEntries(
    Object.entries(bindings).flatMap(([parameter, binding]) =>
      binding.kind === 'recognition' ? [[parameter, binding.recognitionId]] : [],
    ),
  )
}

/** values said by what each of them determines, as a decision carries them: by identity */
export const determined = (question: StoredQuestion, values: Readonly<Record<string, unknown>>) => {
  const ids = determinationIds(question)
  return Object.fromEntries(
    Object.entries(values).map(([parameter, value]) => {
      const id = ids[parameter]
      if (id === undefined) throw new Error(`fixture: nothing determines "${parameter}"`)
      return [id, value]
    }),
  )
}

/**
 * A rule over the determinations a question already has, as the editor saves
 * a change to one. Without this each of them is a new determination, and the
 * ones that stand are let go of.
 */
export const carrying = (
  question: StoredQuestion,
  scoring: ScoringConfigurationDraft,
): ScoringConfigurationDraft => {
  const ids = determinationIds(question)
  return {
    ...scoring,
    recognitions: scoring.recognitions.map((one) => {
      const id = ids[one.handle]
      return id === undefined ? one : { ...one, id }
    }),
  }
}

/** a determination's values by what each of them determines, the way a test writes them */
export const saidOf = (question: StoredQuestion, values: Readonly<Record<string, unknown>>) => {
  const parameters = new Map(
    Object.entries(determinationIds(question)).map(([parameter, id]) => [id, parameter]),
  )
  return Object.fromEntries(
    Object.entries(values).map(([id, value]) => [parameters.get(id) ?? id, value]),
  )
}

/**
 * A granted question's frozen rule told to fail from now on, in a plan that
 * still reads: what a question looks like when its rule stopped paying after
 * it went live, which no write through the service may produce.
 */
export const breakGrant = (
  itemId: string,
  fails: 'refusal' | 'execution' | 'integrity' | 'unavailable' | 'hang',
) =>
  Effect.gen(function* () {
    const stored = one<{
      id: string
      scoring_plan: { planHash: string } & Record<string, unknown>
    }>(
      yield* runSql(sql`
        select r.id, r.scoring_plan from assessment_items i
        join assessment_item_revisions r on r.id = i.current_revision_id
        where i.id = ${itemId}`),
    )
    const { planHash: _stale, ...body } = stored.scoring_plan
    const calculator = body['calculator'] as { config: Record<string, unknown> }
    const broken = {
      ...body,
      calculator: { ...calculator, config: { ...calculator.config, fails } },
    }
    const planHash = hashCanonicalJson(semanticPlanBody(broken as never))
    yield* runSql(sql`
      update assessment_item_revisions
         set scoring_plan = ${JSON.stringify({ ...broken, planHash })}::jsonb
       where id = ${stored.id}`)
  })

export const phase = (over: Partial<PhaseSpecInput> & { phaseKey: string }): PhaseSpecInput => ({
  displayName: over.phaseKey,
  permissionProfile: [],
  ...over,
})

export const GATED = [
  'assessment.entry.create',
  'assessment.entry.edit',
  'assessment.entry.submit',
  'assessment.entry.withdraw',
  'assessment.entry.abandon',
  'assessment.entry.record',
]

/**
 * A running round with people in three places: a student in a class under
 * college A, a second student beside them, a reviewer holding the review
 * role at that exact class, and a member of staff whose record authority is
 * accepted by the batch but anchored to college A only. College B holds a
 * second class, so reach has somewhere to fail.
 */
export const seed = (slug: string) =>
  Effect.gen(function* () {
    const t = one<{ id: string }>(
      yield* runSql(sql`insert into tenants (slug, name) values (${slug}, ${slug}) returning id`),
    ).id
    const college = one<{ id: string }>(
      yield* runSql(
        sql`insert into org_types (tenant_id, name) values (${t}, 'College') returning id`,
      ),
    ).id
    const classType = one<{ id: string }>(
      yield* runSql(
        sql`insert into org_types (tenant_id, name) values (${t}, 'Class') returning id`,
      ),
    ).id
    const root = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, name, path, depth)
        values (${t}, ${college}, 'Root', ${slug.replaceAll('-', '_')}, 0) returning id`),
    ).id
    const node = (parent: string, parentPath: string, type: string, name: string, label: string) =>
      runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
        values (${t}, ${type}, ${parent}, ${name}, ${sql.raw(`'${parentPath}.${label}'`)}, 1)
        returning id`)
    const base = slug.replaceAll('-', '_')
    const collegeA = one<{ id: string }>(yield* node(root, base, college, 'College A', 'a')).id
    const collegeB = one<{ id: string }>(yield* node(root, base, college, 'College B', 'b')).id
    const classA = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
        values (${t}, ${classType}, ${collegeA}, 'Class A1', ${sql.raw(`'${base}.a.a1'`)}, 2)
        returning id`),
    ).id
    const classB = one<{ id: string }>(
      yield* runSql(sql`
        insert into org_nodes (tenant_id, org_type_id, parent_id, name, path, depth)
        values (${t}, ${classType}, ${collegeB}, 'Class B1', ${sql.raw(`'${base}.b.b1'`)}, 2)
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
        values (${t}, ${name}, ${studentType}, ${at}) returning id`)
    const admin = one<{ id: string }>(yield* person('Admin', root)).id
    const s1 = one<{ id: string }>(yield* person('Zhang San', classA)).id
    const s2 = one<{ id: string }>(yield* person('Li Si', classA)).id
    const s3 = one<{ id: string }>(yield* person('Wang Wu', classB)).id
    const reviewer = one<{ id: string }>(yield* person('Reviewer', classA)).id
    const recorder = one<{ id: string }>(yield* person('Recorder', collegeA)).id
    const adminRole = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, permission_mode, system_key)
        values (${t}, 'admin', 'Admin', 'tenant', 'active', 'all-active', 'tenant-admin')
        returning id`),
    ).id
    yield* runSql(
      sql`insert into role_grants (tenant_id, user_id, role_id) values (${t}, ${admin}, ${adminRole})`,
    )
    const reviewRole = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${t}, 'class-reviewer', 'Class reviewer', 'org', 'active', 'allow-list') returning id`),
    ).id
    // the role really carries the authority to judge: standing at the stage
    // node is only half of the reviewer definition, the batch must also have
    // accepted assessment.review.process from this assignment
    yield* runSql(sql`
      insert into role_permissions (tenant_id, role_id, permission_id)
      select ${t}, ${reviewRole}, p.id from permissions p where p.code = 'assessment.review.process'`)
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
      values (${t}, ${reviewer}, ${reviewRole}, ${classA}, 'self')`)
    // the recorder's role really carries entry.record, anchored on college A
    const recordRole = one<{ id: string }>(
      yield* runSql(sql`
        insert into roles (tenant_id, code, name, kind, status, anchor_mode)
        values (${t}, 'recorder', 'Recorder', 'org', 'active', 'allow-list') returning id`),
    ).id
    yield* runSql(sql`
      insert into role_permissions (tenant_id, role_id, permission_id)
      select ${t}, ${recordRole}, p.id from permissions p where p.code = 'assessment.entry.record'`)
    const recordGrant = one<{ id: string }>(
      yield* runSql(sql`
        insert into role_grants (tenant_id, user_id, role_id, org_node_id, coverage)
        values (${t}, ${recorder}, ${recordRole}, ${collegeA}, 'subtree') returning id`),
    ).id
    const principal = (userId: string): Principal => ({ tenantId: t, userId, sessionId: 's' })
    return {
      t,
      classType,
      classA,
      root,
      studentType,
      admin,
      s1,
      s2,
      s3,
      reviewer,
      recorder,
      reviewRole,
      recordGrant,
      principal,
    }
  })

export type Seeded = Effect.Success<ReturnType<typeof seed>>

/** a running batch in its entry phase, one student item, roster imported */
export const runningBatch = (
  f: Seeded,
  over?: {
    profile?: readonly string[]
    stages?: readonly unknown[]
    escalation?: readonly unknown[]
    /** a question whose score depends on what a reviewer determines */
    scoring?: unknown
    /** what the question says about itself */
    display?: unknown
    /** what the question asks for; a file field no payload has to fill, unless a test says */
    form?: unknown
  },
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const batch = yield* assessment.createBatch(
      f.t,
      {
        name: 'Round',
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
        import: { orgNodeIds: [f.root], userTypeIds: [f.studentType] },
      },
      f.principal(f.admin),
    )
    yield* assessment.replacePlan(
      f.t,
      batch.id,
      {
        specs: [
          phase({ phaseKey: 'entry', permissionProfile: [...(over?.profile ?? GATED)] }),
          phase({ phaseKey: 'archive' }),
        ],
      },
      f.principal(f.admin),
    )
    const groups = yield* assessment.replaceScoreGroups(
      f.t,
      batch.id,
      {
        groups: [{ name: '文体', parentGroupId: null, cap: '10.00', floor: null }],
        expectedVersion: 1,
      },
      f.principal(f.admin),
    )
    const item = yield* assessment.createItem(
      f.t,
      batch.id,
      {
        itemType: 'evidence',
        title: '退役复学',
        scoreGroupId: groups.groups[0]!.id,
        maxEntries: 1,
        config: {
          entryChannels: ['participant'],
          formConfig: over?.form ?? { files: {} },
          scoringConfig: over?.scoring ?? fixedScoring('3.00'),
          reviewPolicy: {
            normal: {
              stages: [
                ...(over?.stages ?? [
                  {
                    id: 'class',
                    selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
                    quorum: { type: 'any' },
                  },
                ]),
              ],
            },
            escalation: { stages: [...(over?.escalation ?? [])] },
          },
          ...(over?.display === undefined ? {} : { displayConfig: over.display }),
        },
      },
      f.principal(f.admin),
    )
    // a question is composed as a draft and asked on purpose; a round under
    // test is one whose questions have been published
    yield* assessment.setItemStatus(f.t, item.id, { status: 'active' }, f.principal(f.admin))
    const plan = yield* assessment.getPlan(f.t, batch.id, f.principal(f.admin))
    yield* schedulePhase(f.t, batch.id, plan[0]!.id, Date.now() + 3_600_000, f.principal(f.admin))
    yield* assessment.advancePhase(
      f.t,
      batch.id,
      { to: plan[0]!.id, force: true, reason: 'test enters the phase' },
      f.principal(f.admin),
    )
    // creation already accepted the recorder's authority (the M1 inherit
    // flow); assert the acceptance is there rather than plant a duplicate
    const accepted = yield* runSql(sql`
      select 1 from batch_access_sources s
      join batch_access_source_permissions sp
        on sp.tenant_id = s.tenant_id and sp.source_id = s.id
      where s.batch_id = ${batch.id} and s.subject_id = ${f.recorder}
        and sp.permission_code = 'assessment.entry.record'`)
    if (accepted.rows.length === 0) {
      throw new Error('fixture: the recorder was not accepted at creation')
    }
    const participantOf = (userId: string) =>
      Effect.map(
        runSql(
          sql`select id from batch_participants where batch_id = ${batch.id} and user_id = ${userId}`,
        ),
        (result) => one<{ id: string }>(result).id,
      )
    return {
      batch,
      item,
      p1: yield* participantOf(f.s1),
      p2: yield* participantOf(f.s2),
      p3: yield* participantOf(f.s3),
    }
  })

/** a staged upload of this person's, through the real storage service */
export const staged = (tenantId: string, ownerUserId: string, bytes = 128) =>
  Effect.gen(function* () {
    const storage = yield* Storage
    const ticket = yield* storage.prepareUpload({
      tenantId,
      ownerUserId,
      filename: 'proof.pdf',
      declaredMime: 'application/pdf',
      size: BigInt(bytes),
    })
    backend.put(`attachments/${tenantId}/${ticket.attachmentId}`, Buffer.alloc(bytes))
    const meta = yield* storage.completeUpload({
      tenantId,
      ownerUserId,
      reservationId: ticket.reservationId,
    })
    return meta.id
  })
