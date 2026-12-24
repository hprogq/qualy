import { inspect } from 'node:util'
import { Effect, Exit } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { hashCanonicalJson } from '@qualy/value-schema/hash'
import { ScoringRuntimeCatalog } from '../src/plugin.ts'
import { builtinAggregators, builtinCalculators } from '../src/scoring/builtins.ts'
import { fixedScoring } from '../src/scoring/configuration.ts'
import { frozenCalculatorOf, type ScoringPlan, semanticPlanBody } from '../src/scoring/plan.ts'
import { readScoringPlan } from '../src/scoring/read-plan.ts'
import { auditStoredPlans } from '../src/scoring/stored-plans.ts'
import { Assessment } from '../src/server/index.ts'
import {
  scoringRegistrations,
  storedRuntimeRefOf,
  testDefinitions,
  testRuntime,
} from './support/catalogs.ts'
import { rewritableHistory } from './support/history.ts'
import { draftBatch, recordedConfig, seed, studentConfig } from './support/item-saves.ts'
import { errorOf, ok, one, run } from './support/round.ts'

// An item composed, saved and saved again.

describe.runIf(postgresAvailable)('an item composed and saved', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-item-config')
    await rewritableHistory(db)
  })

  afterAll(async () => {
    await db?.dispose()
  })

  it('creates an item with its first revision, and appends the next on save', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-create')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '退役复学',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: studentConfig(),
            },
            f.principal,
          )
          const revised = yield* assessment.updateItem(
            f.tenant,
            created.id,
            {
              config: studentConfig({ formConfig: { required: [] } }),
              reason: 'loosened the form',
            },
            f.principal,
          )
          const listed = yield* assessment.listItems(f.tenant, batch.id, f.principal)
          return { created, revised, listed }
        }),
      ),
    )

    expect(result.created.currentRevision?.revisionNo).toBe(1)
    // composed as a draft; asking it of the round is a separate, deliberate act
    expect(result.created.status).toBe('draft')
    expect(result.revised.currentRevision?.revisionNo).toBe(2)
    expect(result.revised.currentRevision?.reason).toBe('loosened the form')
    // the first revision is untouched history, not an edit in place
    const first = await db.row<{ form_config: unknown }>(
      `select form_config from assessment_item_revisions where item_id = $1 and revision_no = 1`,
      [result.created.id],
    )
    expect(first.form_config).toEqual({ required: ['certificate'] })
    expect(result.listed.items).toHaveLength(1)
    expect(result.listed.capabilities.canManage).toBe(true)
  })

  it('mints stored identities on save, and a re-spelled draft is no change', async () => {
    // one fixed base: studentConfig() mints fresh review-stage ids per call,
    // and this test's subject is the scoring language alone
    const base = studentConfig()
    const withScoring = (scoringConfig: unknown) => ({ ...base, scoringConfig })
    const draftV2 = (over: Partial<Record<string, unknown>> = {}) => ({
      version: 1,
      calculator: { ref: 'graded-test@1', config: {} },
      aggregator: { ref: 'sum@1', config: {} },
      recognitions: [{ handle: 'lvl', label: '级别', refinement: null, defaultFromFieldId: null }],
      bindings: { level: { kind: 'recognition', handle: 'lvl' } },
      ...over,
    })
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-v2-identity')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '含认定的题',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: withScoring(draftV2()),
            },
            f.principal,
          )
          const stored = created.currentRevision?.scoringConfig as {
            recognitions: Record<string, { label: string }>
            bindings: Record<string, { recognitionId?: string }>
          }
          const id = Object.keys(stored.recognitions)[0]!
          // the same recognition under a different client handle: normalized
          // equal, so nothing appends and no reason is ever demanded
          const respelled = yield* assessment.updateItem(
            f.tenant,
            created.id,
            {
              config: withScoring(
                draftV2({
                  recognitions: [
                    {
                      handle: 'renamed',
                      id,
                      label: '级别',
                      refinement: null,
                      defaultFromFieldId: null,
                    },
                  ],
                  bindings: { level: { kind: 'recognition', handle: 'renamed' } },
                }),
              ),
            },
            f.principal,
          )
          // the stored form itself, read back and submitted verbatim
          const verbatim = yield* assessment.updateItem(
            f.tenant,
            created.id,
            { config: withScoring(stored) },
            f.principal,
          )
          const invented = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              {
                config: withScoring(
                  draftV2({
                    recognitions: [
                      {
                        handle: 'ghost',
                        id: '01920000-0000-7000-8000-0000000000ff',
                        label: 'x',
                        refinement: null,
                        defaultFromFieldId: null,
                      },
                    ],
                    bindings: { level: { kind: 'recognition', handle: 'ghost' } },
                  }),
                ),
              },
              f.principal,
            ),
          )
          return { created, stored, id, respelled, verbatim, invented }
        }),
      ),
    )
    // a server-minted identity, not the client's handle
    expect(result.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    expect(result.stored.recognitions[result.id]?.label).toBe('级别')
    expect(result.stored.bindings['level']?.recognitionId).toBe(result.id)
    // neither re-spelling produced a revision
    expect(result.created.currentRevision?.revisionNo).toBe(1)
    expect(result.respelled.currentRevision?.revisionNo).toBe(1)
    expect(result.verbatim.currentRevision?.revisionNo).toBe(1)
    // and an identity nobody granted is refused by name
    expect(Exit.isFailure(result.invented)).toBe(true)
    expect(inspect(result.invented, { depth: 10 })).toContain('recognition-id-unknown')
  })

  it('hands the previous runtime identity to the same calculator, and only to it', async () => {
    const base = studentConfig()
    const stored = (program: string) => ({
      ...base,
      scoringConfig: {
        version: 1,
        calculator: { ref: 'stored-test@1', config: { program } },
        aggregator: { ref: 'sum@1', config: {} },
        recognitions: {},
        bindings: {},
      },
    })
    const fixedV2 = {
      ...base,
      scoringConfig: {
        version: 1,
        calculator: { ref: 'fixed@1', config: { value: '3' } },
        aggregator: { ref: 'sum@1', config: {} },
        recognitions: {},
        bindings: {},
      },
    }
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-continuation')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '存续的题',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: stored('prog-alpha'),
            },
            f.principal,
          )
          const planOf = (revisionId: string) =>
            Effect.promise(() =>
              db.row<{ scoring_plan: { calculator: { config: { continuation: string | null } } } }>(
                `select scoring_plan from assessment_item_revisions where id = $1`,
                [revisionId],
              ),
            )
          const first = yield* planOf(created.currentRevision!.id)
          // the same calculator, recompiled: the previous frozen identity
          // rides into the compile as an existing continuation
          const kept = yield* assessment.updateItem(
            f.tenant,
            created.id,
            { config: stored('prog-beta') },
            f.principal,
          )
          const second = yield* planOf(kept.currentRevision!.id)
          // another calculator: no borrowed identity
          yield* assessment.updateItem(f.tenant, created.id, { config: fixedV2 }, f.principal)
          // and back: the previous plan is fixed's, so nothing continues
          const returned = yield* assessment.updateItem(
            f.tenant,
            created.id,
            { config: stored('prog-gamma') },
            f.principal,
          )
          const fourth = yield* planOf(returned.currentRevision!.id)
          // a current revision whose frozen plan cannot be read is an
          // invariant failure: the update dies rather than compiling with a
          // fabricated "no previous runtime"
          const intact = yield* Effect.promise(() =>
            db.row<{ scoring_plan: unknown }>(
              `select scoring_plan from assessment_item_revisions where id = $1`,
              [returned.currentRevision!.id],
            ),
          )
          yield* Effect.promise(() =>
            db.query(
              `update assessment_item_revisions
                 set scoring_plan = jsonb_set(scoring_plan, '{planHash}', to_jsonb('f'::text || repeat('0', 63)))
               where id = $1`,
              [returned.currentRevision!.id],
            ),
          )
          const broken = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              { config: stored('prog-delta') },
              f.principal,
            ),
          )
          // the wound was this test's fixture; the shared database is not
          // where it gets to stay
          yield* Effect.promise(() =>
            db.query(
              `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
              [returned.currentRevision!.id, JSON.stringify(intact.scoring_plan)],
            ),
          )
          return { first, second, fourth, broken }
        }),
      ),
    )
    expect(result.first.scoring_plan.calculator.config.continuation).toBeNull()
    expect(result.second.scoring_plan.calculator.config.continuation).toBe('prog-alpha')
    expect(result.fourth.scoring_plan.calculator.config.continuation).toBeNull()
    expect(Exit.isFailure(result.broken)).toBe(true)
  })

  it('carries the V2 protocol from draft to evaluation, end to end', async () => {
    const base = studentConfig()
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-v2-protocol')
          const assessment = yield* Assessment
          const catalogService = yield* ScoringRuntimeCatalog
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '存续程序的题',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: {
                ...base,
                scoringConfig: {
                  version: 1,
                  calculator: { ref: 'stored-test@1', config: { program: 'prog-e2e' } },
                  aggregator: { ref: 'sum@1', config: {} },
                  recognitions: {},
                  bindings: {},
                },
              },
            },
            f.principal,
          )
          const revisionId = created.currentRevision!.id
          const row = yield* Effect.promise(() =>
            db.row<{ scoring_plan: Record<string, unknown> }>(
              `select scoring_plan from assessment_item_revisions where id = $1`,
              [revisionId],
            ),
          )
          // the column round trip reads back through the fail-closed reader
          const plan = yield* readScoringPlan({ id: revisionId, scoringPlan: row.scoring_plan })
          // the boot audit hands the WHOLE frozen fact over, and the stored
          // program accepts nothing less: a green audit is the proof
          const deps = {
            itemTypes: new Map(),
            definitions: testDefinitions(scoringRegistrations, builtinAggregators),
            ...testRuntime(scoringRegistrations),
          }
          yield* auditStoredPlans(deps)
          // the results-side prepare receives the same frozen fact and the
          // program answers
          const prepared = yield* catalogService.prepare(
            plan.calculator.ref,
            frozenCalculatorOf(plan),
            { tenantId: f.tenant, batchId: batch.id },
          )
          const answered = yield* prepared.evaluate({})
          // now the forgery the hash cannot catch: another program's id under
          // a recomputed, self-consistent planHash. The reader stays green -
          // the language is lawful - and the runtime refuses it, because only
          // the program itself knows which fact is its own.
          const forged = JSON.parse(JSON.stringify(row.scoring_plan)) as Record<string, unknown> & {
            calculator: { runtimeRef: { id: string; sha256: string } }
          }
          forged.calculator.runtimeRef = {
            ...storedRuntimeRefOf('prog-other'),
          }
          const { planHash: _dropped, ...forgedBody } = forged
          const sealed = {
            ...forgedBody,
            planHash: hashCanonicalJson(
              semanticPlanBody(forgedBody as unknown as Omit<ScoringPlan, 'planHash'>),
            ),
          }
          yield* Effect.promise(() =>
            db.query(
              `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
              [revisionId, JSON.stringify(sealed)],
            ),
          )
          const readsBack = yield* Effect.exit(
            readScoringPlan({ id: revisionId, scoringPlan: sealed }),
          )
          const audited = yield* Effect.exit(auditStoredPlans(deps))
          // leave the shared database as this test found it
          yield* Effect.promise(() =>
            db.query(
              `update assessment_item_revisions set scoring_plan = $2::jsonb where id = $1`,
              [revisionId, JSON.stringify(row.scoring_plan)],
            ),
          )
          return { plan, answered, readsBack, audited }
        }),
      ),
    )
    expect(result.plan.calculator.runtimeRef).toEqual(storedRuntimeRefOf('prog-e2e'))
    expect(result.answered).toBe('5.00')
    // hash-consistent forgery: lawful to the reader, refused by the runtime
    expect(Exit.isSuccess(result.readsBack)).toBe(true)
    expect(Exit.isFailure(result.audited)).toBe(true)
    expect(inspect(result.audited, { depth: 8 })).toContain(
      'ASSESSMENT_STORED_SCORING_RUNTIME_INVALID',
    )
  })

  it('holds the driver transition rule on the server, not only in the browser', async () => {
    // the browser mints a fresh identity on retype; whoever speaks the api
    // directly meets the same refusal, judged by the driver with both
    // revisions in hand
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-transition')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: '时长认定',
              scoreGroupId: groupId,
              maxEntries: 1,
              config: studentConfig({ formConfig: { kind: 'integer' } }),
            },
            f.principal,
          )
          const retyped = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              created.id,
              { config: studentConfig({ formConfig: { kind: 'decimal' } }), reason: '换类型' },
              f.principal,
            ),
          )
          const kept = yield* assessment.updateItem(
            f.tenant,
            created.id,
            {
              config: studentConfig({ formConfig: { kind: 'integer', required: [] } }),
              reason: '同类型的正常修改',
            },
            f.principal,
          )
          return { retyped, kept }
        }),
      ),
    )
    expect(Exit.isFailure(result.retyped)).toBe(true)
    expect(inspect(result.retyped, { depth: 8 })).toContain('kind-change-requires-new-field')
    expect(result.kept.currentRevision?.revisionNo).toBe(2)
  })

  it('compiles a candidate configuration exactly once per save', async () => {
    // With a service-backed calculator, a second compilation is a second
    // read of runtime facts - two moments that may disagree about what was
    // frozen. The candidate is compiled once; the impact trial and the
    // appended revision are both fed THAT plan.
    const calls: string[] = []
    const real = testRuntime([...builtinCalculators])
    const counting = ScoringRuntimeCatalog.of({
      compile: (ref, config, context) => {
        calls.push(ref)
        return real.compile(ref, config, context)
      },
      verify: real.verify,
      prepare: real.prepare,
    })
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-compile-once')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const created = yield* assessment
            .createItem(
              f.tenant,
              batch.id,
              {
                itemType: 'evidence',
                title: '志愿服务',
                scoreGroupId: groupId,
                maxEntries: 1,
                config: studentConfig(),
              },
              f.principal,
            )
            .pipe(Effect.provideService(ScoringRuntimeCatalog, counting))
          const afterCreate = calls.length
          yield* assessment
            .updateItem(
              f.tenant,
              created.id,
              {
                config: studentConfig({
                  scoringConfig: fixedScoring('4.00'),
                }),
                reason: '调整分值',
              },
              f.principal,
            )
            .pipe(Effect.provideService(ScoringRuntimeCatalog, counting))
          return { afterCreate, total: calls.length }
        }),
      ),
    )
    expect(result.afterCreate).toBe(1)
    expect(result.total - result.afterCreate).toBe(1)
  })

  it('demands a reason for scoring-semantic changes on a running round, and only those', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-reason')
          const assessment = yield* Assessment
          const { batch, groupId, groupsVersion } = yield* draftBatch(f, 'Round')
          // the round runs before anything is composed: a draft round asks
          // nobody for a reason, so an exemption tested under one would be
          // carried by the round's status instead of the question's
          const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
          yield* assessment.schedulePhase(
            f.tenant,
            batch.id,
            plan[0]!.id,
            Date.now() + 3_600_000,
            f.principal,
          )
          const running = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'worth three',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig(),
            },
            f.principal,
          )
          // the rule is about a question the round has already asked: one
          // still being composed has promised nobody anything (§32.60).
          // Worth three becomes worth four with nothing said.
          const composing = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              item.id,
              {
                config: studentConfig({
                  scoringConfig: fixedScoring('4.00'),
                }),
              },
              f.principal,
            ),
          )
          yield* assessment.setItemStatus(f.tenant, item.id, { status: 'active' }, f.principal)
          // worth four becomes worth five, silently: refused
          const silent = yield* Effect.exit(
            assessment.updateItem(
              f.tenant,
              item.id,
              {
                config: studentConfig({
                  scoringConfig: fixedScoring('5.00'),
                }),
              },
              f.principal,
            ),
          )
          // the same change with a sentence attached: accepted
          const spoken = yield* assessment.updateItem(
            f.tenant,
            item.id,
            {
              config: studentConfig({
                scoringConfig: fixedScoring('5.00'),
              }),
              reason: 'college adjusted the standard',
            },
            f.principal,
          )
          // a title is decoration; no reason needed even on a running round
          const renamed = yield* assessment.updateItem(
            f.tenant,
            item.id,
            { title: 'worth five' },
            f.principal,
          )
          // a cap moving on a running round without a reason: refused
          const capSilent = yield* Effect.exit(
            assessment.replaceScoreGroups(
              f.tenant,
              batch.id,
              {
                groups: [
                  { id: groupId, name: '文体', parentGroupId: null, cap: '6.00', floor: null },
                ],
                expectedVersion: groupsVersion,
              },
              f.principal,
            ),
          )
          const capSpoken = yield* assessment.replaceScoreGroups(
            f.tenant,
            batch.id,
            {
              groups: [
                { id: groupId, name: '文体', parentGroupId: null, cap: '6.00', floor: null },
              ],
              expectedVersion: groupsVersion,
              reason: 'ceiling lowered by the college',
            },
            f.principal,
          )
          return { running, composing, silent, spoken, renamed, capSilent, capSpoken }
        }),
      ),
    )

    const issuesOf = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ issues?: readonly { reason: string }[] }>(exit)?.issues ?? []).map(
        (issue) => issue.reason,
      )
    // the exemption belongs to the question, so the round has to have been
    // running when the composing edit went through
    expect(result.running.status).toBe('active')
    // composing an unpublished question needs no explanation
    expect(result.composing._tag).toBe('Success')
    expect(issuesOf(result.silent)).toContain('reason-required')
    // the composing edit appended its own revision, so the spoken one is third
    expect(result.spoken.currentRevision?.revisionNo).toBe(3)
    expect(result.renamed.title).toBe('worth five')
    const refusalsOf = (exit: Exit.Exit<unknown, unknown>) =>
      (errorOf<{ refusals?: readonly { reason: string }[] }>(exit)?.refusals ?? []).map(
        (refusal) => refusal.reason,
      )
    expect(refusalsOf(result.capSilent)).toContain('reason-required')
    expect(result.capSpoken.groups[0]!.cap).toBe('6.0000')
  })

  it('freezes who may file once anything has been filed', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-source')
          const assessment = yield* Assessment
          const { batch, groupId } = yield* draftBatch(f, 'Round')
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'student question',
              scoreGroupId: groupId,
              maxEntries: null,
              config: studentConfig(),
            },
            f.principal,
          )
          // with no entries, the source may still change
          const beforeEntries = yield* assessment.updateItem(
            f.tenant,
            item.id,
            { config: recordedConfig() },
            f.principal,
          )
          yield* assessment.updateItem(f.tenant, item.id, { config: studentConfig() }, f.principal)
          // one draft entry exists now - even a draft freezes the source,
          // because the policy layer reads it to decide who may act
          const participant = one<{ id: string }>(
            yield* runSql(sql`
              select id from batch_participants
              where batch_id = ${batch.id} and user_id = ${f.student}`),
          ).id
          yield* runSql(sql`
            insert into entries (tenant_id, batch_id, item_id, participant_id, source, status)
            values (${f.tenant}, ${batch.id}, ${item.id}, ${participant}, 'self', 'draft')`)
          const frozen = yield* Effect.exit(
            assessment.updateItem(f.tenant, item.id, { config: recordedConfig() }, f.principal),
          )
          return { beforeEntries, frozen }
        }),
      ),
    )

    expect(result.beforeEntries.currentRevision?.entryChannels).toEqual(['administrative'])
    const issues = errorOf<{ issues?: readonly { reason: string }[] }>(result.frozen)
    expect((issues?.issues ?? []).map((issue) => issue.reason)).toContain('entry-channels-frozen')
  })

  it('writes nothing down for a change that changed nothing', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('item-noop')
          const assessment = yield* Assessment
          const { batch, groupId, groupsVersion } = yield* draftBatch(f, 'Round')
          // one config value, used for both saves: the helper mints fresh
          // role ids per call, and "identical" must actually mean identical
          const config = studentConfig()
          const item = yield* assessment.createItem(
            f.tenant,
            batch.id,
            {
              itemType: 'evidence',
              title: 'stable question',
              scoreGroupId: groupId,
              maxEntries: null,
              config,
            },
            f.principal,
          )
          const plan = yield* assessment.getPlan(f.tenant, batch.id, f.principal)
          yield* assessment.schedulePhase(
            f.tenant,
            batch.id,
            plan[0]!.id,
            Date.now() + 3_600_000,
            f.principal,
          )
          const activated = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
          // the same configuration again, and the same groups again
          const resaved = yield* assessment.updateItem(f.tenant, item.id, { config }, f.principal)
          yield* assessment.replaceScoreGroups(
            f.tenant,
            batch.id,
            {
              groups: [
                { id: groupId, name: '文体', parentGroupId: null, cap: '10.00', floor: null },
              ],
              expectedVersion: groupsVersion,
            },
            f.principal,
          )
          const after = yield* assessment.getBatch(f.tenant, batch.id, f.principal)
          return { activated, resaved, after }
        }),
      ),
    )

    // no new revision, no counter movement, no event: nothing happened, and
    // the record says so by staying quiet
    expect(result.resaved.currentRevision?.revisionNo).toBe(1)
    expect(result.after.configRevision).toBe(result.activated.configRevision)
  })
})
