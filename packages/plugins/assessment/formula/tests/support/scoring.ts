// A round whose questions are scored by published formulas, driven through the
// real assessment service: what a suite needs to follow a formula from its
// publication to somebody's account.

import { ItemPayloadInvalid, type ItemTypeDriver } from '@qualy/plugin-assessment/plugin'
import { Assessment, assessmentTestLayer, schedulePhase } from '@qualy/plugin-assessment/testkit'
import { runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { Effect, Layer, Schema } from 'effect'
import { sql } from 'kysely'
import { formula1, formulaAuthoringPolicy, plainLanguageLayer } from '../../src/testkit/index.ts'
import { libraryStack } from './library.ts'
import { one, seedFormulaFixture } from './stack.ts'

/** a question that asks for nothing: how it is scored is the subject, not how it is filed */
const anything: ItemTypeDriver = {
  id: 'plain',
  configSchema: Schema.Struct({}),
  decodePayload: (_config, payload) =>
    payload === null || typeof payload === 'object'
      ? Effect.succeed(payload)
      : Effect.fail(new ItemPayloadInvalid([])),
  attachmentRefs: () => [],
  interaction: 'entry',
  scoring: { calculator: 'fixed@1', aggregator: 'sum@1' },
}

export const scoringStack = (url: string, languages = plainLanguageLayer) =>
  assessmentTestLayer({
    itemTypes: [anything],
    calculators: [formula1],
    policies: [formulaAuthoringPolicy],
  }).pipe(Layer.provideMerge(libraryStack(url, languages)))

export type ScoringServices = Layer.Success<ReturnType<typeof scoringStack>>

export const runScoring = <A, E>(
  url: string,
  effect: Effect.Effect<A, E, ScoringServices>,
  languages?: typeof plainLanguageLayer,
) => Effect.runPromiseExit(Effect.provide(effect, scoringStack(url, languages)))

/**
 * A round that has begun, where the office may record for people. Author A
 * administers it beside the tenant's administrator, as completely as they do.
 */
export const openRound = (slug: string) =>
  Effect.gen(function* () {
    const f = yield* seedFormulaFixture(slug)
    const assessment = yield* Assessment
    const as = f.principal(f.authorA)
    yield* runSql(sql`
      insert into role_grants (tenant_id, user_id, role_id)
      select ${f.t}, ${f.authorA}, id from roles
       where tenant_id = ${f.t} and system_key = 'tenant-admin'`)
    const people = one<{ id: string }>(
      yield* runSql(sql`select id from user_types where tenant_id = ${f.t}`),
    ).id
    const { id: batchId } = yield* assessment.createBatch(
      f.t,
      {
        name: slug,
        materialRange: { start: '2026-03-01', end: '2026-09-01' },
        import: { orgNodeIds: [f.collegeA], userTypeIds: [people] },
      },
      as,
    )
    const phase = (phaseKey: string, permissionProfile: readonly string[] = []) => ({
      phaseKey,
      displayName: phaseKey,
      permissionProfile,
    })
    const specs = [phase('entry', ['assessment.entry.record']), phase('archive')]
    yield* assessment.replacePlan(f.t, batchId, { specs }, as)
    const [entry] = yield* assessment.getPlan(f.t, batchId, as)
    yield* schedulePhase(f.t, batchId, entry!.id, Date.now() + 3_600_000, as)
    yield* assessment.advancePhase(
      f.t,
      batchId,
      { to: entry!.id, force: true, reason: 'the round opens' },
      as,
    )
    const { groups } = yield* assessment.replaceScoreGroups(
      f.t,
      batchId,
      {
        groups: [{ name: 'Everything', parentGroupId: null, cap: null, floor: null }],
        expectedVersion: 1,
      },
      as,
    )
    const participantId = one<{ id: string }>(
      yield* runSql(sql`
        select id from batch_participants where batch_id = ${batchId} and user_id = ${f.bystander}`),
    ).id
    return { f, as, batchId, groupId: groups[0]!.id, participantId }
  })

export type OpenRound = Effect.Success<ReturnType<typeof openRound>>

const stage = (id: string) => ({
  id,
  selector: {
    kind: 'roleAt',
    nodeTypeId: '01920000-0000-7000-8000-0000000000d1',
    roleIds: ['01920000-0000-7000-8000-0000000000d2'],
  },
  quorum: { type: 'any' },
})

/** scored by exactly this version, whose one value an office determines when it records */
export const scoredBy = (versionId: string, valueId?: string) => ({
  entryChannels: ['administrative'] as const,
  formConfig: {},
  scoringConfig: {
    version: 1,
    calculator: { ref: 'formula@1', config: { versionId } },
    aggregator: { ref: 'sum@1', config: {} },
    recognitions: [
      {
        handle: 'value',
        ...(valueId === undefined ? {} : { id: valueId }),
        label: '数值',
        refinement: null,
        defaultFromFieldId: null,
      },
    ],
    bindings: { value: { kind: 'recognition', handle: 'value' } },
  },
  reviewPolicy: {
    normal: { stages: [stage('s1')] },
    // where an appeal against what the office recorded goes
    escalation: { stages: [stage('a1')] },
  },
})

/** a question of this round scored by this version, as somebody saves it */
export const createQuestion = (
  { f, batchId, groupId }: OpenRound,
  title: string,
  versionId: string,
  as: Principal,
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const item = yield* assessment.createItem(
      f.t,
      batchId,
      {
        itemType: 'plain',
        title,
        scoreGroupId: groupId,
        maxEntries: null,
        config: scoredBy(versionId),
      },
      as,
    )
    const { recognitions } = item.currentRevision!.scoringConfig as {
      recognitions: Record<string, unknown>
    }
    return { id: item.id, valueId: Object.keys(recognitions)[0]! }
  })

/** the same, open for the office to record in */
export const openQuestion = (round: OpenRound, title: string, versionId: string) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    const question = yield* createQuestion(round, title, versionId, round.as)
    yield* assessment.setItemStatus(round.f.t, question.id, { status: 'active' }, round.as)
    return question
  })

/** the office records one claim, with this as what is determined of it */
export const record = (
  { f, as, participantId }: OpenRound,
  question: { readonly id: string; readonly valueId: string },
  value: string,
) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    return yield* assessment.createEntry(
      f.t,
      {
        itemId: question.id,
        participantId,
        payload: {},
        note: 'the register',
        recognition: { values: { [question.valueId]: value } },
      },
      as,
    )
  })

/** what the person this round is about reads as their total */
export const totalOf = ({ f, batchId }: OpenRound) =>
  Effect.gen(function* () {
    const assessment = yield* Assessment
    return (yield* assessment.getMyResult(f.t, batchId, f.principal(f.bystander))).total
  })
