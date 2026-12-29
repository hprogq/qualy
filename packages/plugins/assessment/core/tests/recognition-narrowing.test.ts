import { Effect } from 'effect'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestContext, postgresAvailable, runSql } from '@qualy/plugin-database/testkit'
import { Assessment } from '../src/server/index.ts'
import { gradedScoring, narrowFactTest, twoFactScoring } from './support/catalogs.ts'
import { REVIEW_OPEN } from './support/determinations.ts'
import {
  carrying,
  decideReviewAtCurrentStage,
  determinationIds,
  determined,
  errorOf,
  ok,
  one,
  run,
  runningBatch,
  saidOf,
  seed,
  type Seeded,
  THREE_DAYS,
} from './support/round.ts'

// A question that admits less than it did, with determinations already made on it.

describe.runIf(postgresAvailable)('a question changed under its determinations', () => {
  let db: Awaited<ReturnType<typeof createTestContext>>

  beforeAll(async () => {
    db = await createTestContext('assessment-recognition')
  }, 120_000)
  afterAll(async () => {
    await db.dispose()
  })

  interface RecognitionRow {
    id: string
    entryId: string
    values: Record<string, unknown>
    source: string
    supersedesId: string | null
    reviewInstanceId: string | null
    reviewEventId: string | null
    itemRevisionId: string
    createdBy: string | null
  }

  const recognitionsOf = (entryId: string) =>
    Effect.map(
      runSql(sql`
        select r.id as "id", r.entry_id as "entryId", r.values as "values", r.source as "source",
               r.supersedes_id as "supersedesId", r.review_instance_id as "reviewInstanceId",
               r.review_event_id as "reviewEventId", r.item_revision_id as "itemRevisionId",
               r.created_by as "createdBy", v.scoring_config as "scoringConfig"
        from entry_recognitions r join assessment_item_revisions v on v.id = r.item_revision_id
        where r.entry_id = ${entryId} order by r.created_at`),
      // the values by what each of them determines, under the version that asked for them
      (result) =>
        (result as { rows: (RecognitionRow & { scoringConfig: unknown })[] }).rows.map(
          ({ scoringConfig, ...row }): RecognitionRow => ({
            ...row,
            values: saidOf({ currentRevision: { scoringConfig } }, row.values),
          }),
        ),
    )

  // Where the next reviewer starts from.
  //
  // A round that re-read the student's claim would quietly undo every
  // correction made below it: the whole reason a claim reaches an appeal is
  // that somebody disagreed with what it was recognised as. These two use a
  // question whose score actually depends on the determination - national
  // pays 10.00, provincial pays 4.00 - because with the empty determination
  // production has today, "carried forward" and "read off the filing again"
  // are the same object and neither test would fail.

  const at = (f: Seeded, id: string) => ({
    id,
    selector: { kind: 'roleAt', nodeTypeId: f.classType, roleIds: [f.reviewRole] },
    quorum: { type: 'any' },
  })

  const graded = (f: Seeded) =>
    runningBatch(f, {
      profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
      scoring: gradedScoring,
      stages: [at(f, 'class')],
      // an appeal needs somewhere to be heard
      escalation: [at(f, 'dept')],
    })

  /** the claim as filed: the student says it was a national award */
  const claimed = (f: Seeded, g: { item: { id: string } }, participantId: string) =>
    Effect.gen(function* () {
      const assessment = yield* Assessment
      const as = f.principal(f.s1)
      const entry = yield* assessment.createEntry(
        f.t,
        { itemId: g.item.id, participantId, payload: { 'claimed-level-slot': 'national' } },
        as,
      )
      const sent = yield* assessment.setEntryStatus(f.t, entry.id, 'in_review', as)
      return { entryId: entry.id, instanceId: sent.currentReviewInstanceId! }
    })

  /** a determination by an identity minted for the save that was refused */
  const DETERMINATION = expect.stringMatching(/^scoringConfig\.recognitions\.[0-9a-f-]{36}$/)

  it('refuses to strand a determination somebody already made', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-compat')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* graded(f)
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: {
                values: determined(g.item, { level: 'provincial' }),
                reason: '证书落款为省级主办单位',
              },
            },
            f.principal(f.reviewer),
          )
          // the administrator takes away the determination the claim stands on
          // and sets up another in its place. Scoring reads today's plan, so
          // the approved claim would be approved and unscorable - and nothing
          // would say so until somebody opened a results page
          const replaced = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: gradedScoring,
            reviewPolicy: {
              normal: { stages: [at(f, 'class')] },
              escalation: { stages: [at(f, 'dept')] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              { config: replaced, reason: '换一项认定' },
              admin,
            ),
          )
          return {
            entryId,
            level: determinationIds(g.item)['level'],
            refused: errorOf<{ issues: readonly { path: string; reason: string }[] }>(asked)!,
          }
        }),
      ),
    )

    // the save stops and names the claim it would strand: there is no
    // remedy a student or a reviewer could carry out, so it is not a
    // decision to offer - it is a configuration that cannot be saved
    expect(result.refused.issues).toEqual([
      // why, per determination: the claim stands determined without the new
      // one, and carries the one that was taken away
      { path: DETERMINATION, reason: 'strands-determination-missing', count: 1 },
      {
        path: `scoringConfig.recognitions.${result.level}`,
        reason: 'strands-determination-removed',
        count: 1,
      },
      {
        path: `scoringConfig.recognitions:${result.entryId}`,
        reason: 'strands-existing-recognition',
      },
    ])
  })

  it('refuses to leave an open round determining under a contract nobody can read', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-open-round')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* graded(f)
          // a round is open and has determined nothing yet
          const { entryId } = yield* claimed(f, g, g.p1)
          const replaced = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: gradedScoring,
            reviewPolicy: {
              normal: { stages: [at(f, 'class')] },
              escalation: { stages: [at(f, 'dept')] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              { config: replaced, reason: '换一项认定' },
              admin,
            ),
          )
          return {
            entryId,
            level: determinationIds(g.item)['level'],
            refused: errorOf<{ issues: readonly { path: string; reason: string }[] }>(asked)!,
          }
        }),
      ),
    )

    // the round judges by the contract it opened with, and would settle on a
    // determination the new plan cannot read - so the save stops rather than
    // letting that round walk toward an unscorable approval
    expect(result.refused.issues).toEqual([
      // the round may still settle on the one that was taken away, and can
      // never settle on the one put in its place
      {
        path: `scoringConfig.recognitions.${result.level}`,
        reason: 'strands-determination-removed',
        count: 1,
      },
      { path: DETERMINATION, reason: 'strands-open-round', count: 1 },
      {
        path: `scoringConfig.recognitions:${result.entryId}`,
        reason: 'strands-existing-recognition',
      },
    ])
  })

  // The same trials with a typed window instead of a renamed id: the
  // narrowing gate must be a judgement about VALUES, not about the shape of
  // the configuration change.

  const narrowScoring = {
    ...twoFactScoring,
    calculator: { ref: narrowFactTest.ref, config: {} },
  }
  const policyOf = (f: Seeded) => ({
    normal: { stages: [at(f, 'class')] },
    escalation: { stages: [at(f, 'dept')] },
  })
  const twoFacted = (f: Seeded, scoring: unknown = twoFactScoring) =>
    runningBatch(f, {
      profile: [...REVIEW_OPEN, 'assessment.entry.appeal'],
      scoring,
      stages: [at(f, 'class')],
      escalation: [at(f, 'dept')],
    })

  // Sent back and filed again, a claim stands as nothing: what it was
  // determined as is what the round now open is there to replace.
  it('lets go of a value only a claim filed again was once determined as', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-refiled-narrow')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* twoFacted(f)
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          const determine = (round: string, ordinal: number) =>
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              round,
              {
                decision: 'approve',
                comment: 'checked',
                recognition: { values: determined(g.item, { level: 'national', ordinal }) },
              },
              f.principal(f.reviewer),
            )
          yield* determine(instanceId, 9)
          yield* assessment.interveneOnEntry(
            f.t,
            entryId,
            { kind: 'return-for-revision', reason: '序位有误', within: THREE_DAYS },
            admin,
          )
          yield* assessment.appendEntryRevision(
            f.t,
            entryId,
            { payload: { 'claimed-level-slot': 'national' } },
            f.principal(f.s1),
          )
          const again = yield* assessment.setEntryStatus(
            f.t,
            entryId,
            'in_review',
            f.principal(f.s1),
          )
          // 9 was determined of the filing that was sent back; the narrow
          // calculator reads 1..5, and nothing in force is outside that
          const saved = yield* assessment.updateItem(
            f.t,
            g.item.id,
            {
              config: {
                entryChannels: ['participant'] as const,
                formConfig: { files: {} },
                scoringConfig: carrying(g.item, narrowScoring),
                reviewPolicy: policyOf(f),
              },
              reason: '收紧序位',
            },
            admin,
          )
          yield* determine(again.currentReviewInstanceId!, 3)
          return { saved, rows: yield* recognitionsOf(entryId) }
        }),
      ),
    )

    expect(result.saved.currentRevision?.revisionNo).toBe(2)
    expect(result.rows.map(({ values }) => values['ordinal'])).toEqual([9, 3])
  })

  it('refuses to narrow a window a determination already sits outside', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-narrow')
          const assessment = yield* Assessment
          const g = yield* twoFacted(f)
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: { values: determined(g.item, { level: 'national', ordinal: 9 }) },
            },
            f.principal(f.reviewer),
          )
          // ordinal 9 was determined; the narrow calculator reads 1..5
          const narrowed = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: carrying(g.item, narrowScoring),
            reviewPolicy: policyOf(f),
          }
          // the editor asks while the narrowing is still being composed, and
          // is told the same thing the save would be - with nothing written
          const read = yield* assessment.checkItem(
            f.t,
            g.batch.id,
            {
              itemId: g.item.id,
              itemType: g.item.itemType,
              scoreGroupId: g.item.scoreGroupId,
              config: narrowed,
            },
            f.principal(f.admin),
          )
          const asked = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              { config: narrowed, reason: '收紧序位' },
              f.principal(f.admin),
            ),
          )
          return {
            entryId,
            ids: determinationIds(g.item),
            read,
            refused: errorOf<{ issues: readonly { path: string; reason: string }[] }>(asked)!,
          }
        }),
      ),
    )

    expect(result.refused.issues).toEqual([
      // the value is the fault, so the value is named
      {
        path: `scoringConfig.recognitions.${result.ids['ordinal']}`,
        reason: 'strands-determined-value',
        count: 1,
        values: ['9'],
      },
      {
        path: `scoringConfig.recognitions:${result.entryId}`,
        reason: 'strands-existing-recognition',
      },
    ])
    // asked beforehand, the cause without the claims - a screen has a row for
    // a determination, by the handle it submitted, and none for somebody's
    // record
    expect(result.read.issues).toEqual([
      {
        path: `scoringConfig.recognitions.${result.ids['ordinal']}`,
        handle: 'ordinal',
        reason: 'strands-determined-value',
        count: 1,
        values: ['9'],
      },
    ])
    // and what each determination already holds, so the editor can keep it
    // from being let go of in the first place
    expect(result.read.standing).toEqual([
      {
        recognitionId: result.ids['level'],
        records: 1,
        openRounds: 0,
        determined: ['national'],
      },
      { recognitionId: result.ids['ordinal'], records: 1, openRounds: 0, determined: ['9'] },
    ])
  })

  it('lets a narrowing through when every determination still fits', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-narrow-ok')
          const assessment = yield* Assessment
          const g = yield* twoFacted(f)
          const { instanceId } = yield* claimed(f, g, g.p1)
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: { values: determined(g.item, { level: 'national', ordinal: 3 }) },
            },
            f.principal(f.reviewer),
          )
          // ordinal 3 fits the narrow window; nothing is stranded, so the
          // save must not be refused over the determinations
          const asked = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: {
                  entryChannels: ['participant'] as const,
                  formConfig: { files: {} },
                  scoringConfig: carrying(g.item, narrowScoring),
                  reviewPolicy: policyOf(f),
                },
                reason: '收紧序位',
              },
              f.principal(f.admin),
            ),
          )
          return errorOf<{ issues?: readonly { reason: string }[] }>(asked)
        }),
      ),
    )

    expect(result?.issues).toBeUndefined()
  })

  // Rounds keep opening for as long as claims are filed, so a narrowing that
  // waited for none to be open would wait for ever. It goes through, and the
  // round's own decision is where a value narrowed away is stopped.
  it('lets a window narrow while a round is open, and stops the narrowed value at the decision', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-narrow-open')
          const assessment = yield* Assessment
          const g = yield* twoFacted(f)
          const { instanceId } = yield* claimed(f, g, g.p1)
          const narrowed = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: {
                  entryChannels: ['participant'] as const,
                  formConfig: { files: {} },
                  scoringConfig: carrying(g.item, narrowScoring),
                  reviewPolicy: policyOf(f),
                },
                reason: '收紧序位',
              },
              f.principal(f.admin),
            ),
          )
          // 9 is inside the contract the round opened with and outside the
          // plan that would have to score it
          const outside = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              {
                decision: 'approve',
                comment: 'checked',
                recognition: { values: determined(g.item, { level: 'national', ordinal: 9 }) },
              },
              f.principal(f.reviewer),
            ),
          )
          const inside = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              {
                decision: 'approve',
                comment: 'checked',
                recognition: { values: determined(g.item, { level: 'national', ordinal: 3 }) },
              },
              f.principal(f.reviewer),
            ),
          )
          return { narrowed: narrowed._tag, outside: outside._tag, inside: inside._tag }
        }),
      ),
    )
    expect(result).toEqual({ narrowed: 'Success', outside: 'Failure', inside: 'Success' })
  })

  // The narrowing that matters most in practice leaves the arithmetic alone
  // and tightens only what the question admits (§32.84 ③⑤): an option
  // switched off, a bound pulled in. The calculator would still read the
  // value, so it is today's admission itself that has to stop it where the
  // round would settle - and the preview says the same before the press.
  it('stops a value the question stopped admitting, though the arithmetic still reads it', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-refined-open')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const authored = (refined: boolean, ids?: { level: string; ordinal: string }) => ({
            version: 1,
            calculator: { ref: 'two-fact-test@1', config: {} },
            aggregator: { ref: 'sum@1', config: {} },
            recognitions: [
              {
                handle: 'lvl',
                ...(ids === undefined ? {} : { id: ids.level }),
                label: '级别',
                refinement: refined ? { type: 'string', enum: ['national'] } : null,
                defaultFromFieldId: null,
              },
              {
                handle: 'ord',
                ...(ids === undefined ? {} : { id: ids.ordinal }),
                label: '序位',
                refinement: { type: 'integer', minimum: 1, maximum: refined ? 5 : 10 },
                defaultFromFieldId: null,
              },
            ],
            bindings: {
              level: { kind: 'recognition', handle: 'lvl' },
              ordinal: { kind: 'recognition', handle: 'ord' },
            },
          })
          const g = yield* twoFacted(f, authored(false))
          const { instanceId } = yield* claimed(f, g, g.p1)
          const { level: levelId, ordinal: ordinalId } = determinationIds(g.item)
          const ids = { level: levelId!, ordinal: ordinalId! }
          const narrowed = yield* Effect.exit(
            assessment.updateItem(
              f.t,
              g.item.id,
              {
                config: {
                  entryChannels: ['participant'] as const,
                  formConfig: { files: {} },
                  scoringConfig: authored(true, ids),
                  reviewPolicy: policyOf(f),
                },
                reason: '停用省级并收紧序位',
              },
              admin,
            ),
          )
          const values = (level: string, ordinal: number) => ({
            [ids.level]: level,
            [ids.ordinal]: ordinal,
          })
          const decide = (level: string, ordinal: number) =>
            Effect.exit(
              decideReviewAtCurrentStage(
                assessment,
                f.t,
                instanceId,
                {
                  decision: 'approve',
                  comment: 'checked',
                  recognition: { values: values(level, ordinal) },
                },
                f.principal(f.reviewer),
              ),
            )
          const preview = (level: string, ordinal: number) =>
            assessment.previewDetermination(
              f.t,
              instanceId,
              values(level, ordinal),
              f.principal(f.reviewer),
            )
          // the form offers only what both admit, before anything is typed
          const form = (yield* assessment.getReviewInstance(
            f.t,
            instanceId,
            f.principal(f.reviewer),
          )).recognitionForm!
          const offered = (id: string) => form.fields.find((field) => field.id === id)!.schema
          const previewedOption = yield* preview('provincial', 3)
          const previewedBound = yield* preview('national', 8)
          const option = yield* decide('provincial', 3)
          const bound = yield* decide('national', 8)
          const settled = yield* decide('national', 3)
          const recognitions = one<{ n: number }>(
            yield* runSql(sql`
              select count(*)::int as n from entry_recognitions r
              join review_instances ri on ri.id = r.review_instance_id
              where ri.id = ${instanceId}`),
          ).n
          return {
            ids,
            narrowed: narrowed._tag,
            offeredLevel: offered(ids.level),
            offeredOrdinal: offered(ids.ordinal),
            previewedOption,
            previewedBound,
            option: errorOf<{ issues: readonly { field: string }[] }>(option),
            bound: errorOf<{ issues: readonly { field: string }[] }>(bound),
            settled: settled._tag,
            recognitions,
          }
        }),
      ),
    )
    expect(result.narrowed).toBe('Success')
    expect(result.offeredLevel).toMatchObject({ enum: ['national'] })
    expect(result.offeredOrdinal).toMatchObject({ minimum: 1, maximum: 5 })
    // what today's question no longer admits is said before and at the press
    expect(result.previewedOption.issues.map((issue) => issue.recognitionId)).toEqual([
      result.ids.level,
    ])
    expect(result.previewedOption.amount).toBeNull()
    expect(result.previewedBound.issues.map((issue) => issue.recognitionId)).toEqual([
      result.ids.ordinal,
    ])
    expect(result.option?.issues.map((issue) => issue.field)).toEqual([
      `recognition.${result.ids.level}`,
    ])
    expect(result.bound?.issues.map((issue) => issue.field)).toEqual([
      `recognition.${result.ids.ordinal}`,
    ])
    // and what it still admits settles; nothing was written for the others
    expect(result.settled).toBe('Success')
    expect(result.recognitions).toBe(1)
  })

  it('holds an open round to the window it opened with', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-frozen-window')
          const assessment = yield* Assessment
          const g = yield* twoFacted(f, narrowScoring)
          const { entryId, instanceId } = yield* claimed(f, g, g.p1)
          const before = yield* Effect.map(
            runSql(
              sql`select current_revision_id as "id" from assessment_items where id = ${g.item.id}`,
            ),
            (rows) => one<{ id: string }>(rows).id,
          )
          // widening 1..5 to 1..10 strands nothing, so the save goes through
          yield* assessment.updateItem(
            f.t,
            g.item.id,
            {
              config: {
                entryChannels: ['participant'] as const,
                formConfig: { files: {} },
                scoringConfig: carrying(g.item, twoFactScoring),
                reviewPolicy: policyOf(f),
              },
              reason: '放宽序位',
            },
            f.principal(f.admin),
          )
          const after = yield* Effect.map(
            runSql(
              sql`select current_revision_id as "id" from assessment_items where id = ${g.item.id}`,
            ),
            (rows) => one<{ id: string }>(rows).id,
          )
          // the sitting round still judges by the contract it opened with:
          // 8 is legal under the question as it reads today, and refused
          const wide = yield* Effect.exit(
            decideReviewAtCurrentStage(
              assessment,
              f.t,
              instanceId,
              {
                decision: 'approve',
                comment: 'checked',
                recognition: { values: determined(g.item, { level: 'national', ordinal: 8 }) },
              },
              f.principal(f.reviewer),
            ),
          )
          yield* decideReviewAtCurrentStage(
            assessment,
            f.t,
            instanceId,
            {
              decision: 'approve',
              comment: 'checked',
              recognition: { values: determined(g.item, { level: 'national', ordinal: 4 }) },
            },
            f.principal(f.reviewer),
          )
          return {
            before,
            after,
            ordinal: determinationIds(g.item)['ordinal'],
            wide: errorOf<{ issues: readonly { field: string; reason: string }[] }>(wide)!,
            rows: yield* recognitionsOf(entryId),
          }
        }),
      ),
    )

    expect(result.after).not.toBe(result.before)
    expect(result.wide.issues).toEqual([
      { field: `recognition.${result.ordinal}`, reason: 'maximum' },
    ])
    // and what it settled on is recorded against the revision it judged by
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]!.itemRevisionId).toBe(result.before)
  })

  it('lets a change through that every open round could still satisfy', async () => {
    const result = ok(
      await run(
        db.url,
        Effect.gen(function* () {
          const f = yield* seed('rec-open-ok')
          const assessment = yield* Assessment
          const admin = f.principal(f.admin)
          const g = yield* graded(f)
          yield* claimed(f, g, g.p1)
          // the same determinations, a different amount: nothing a round
          // could produce becomes unreadable, so there is nothing to refuse
          const repriced = {
            entryChannels: ['participant'] as const,
            formConfig: { files: {} },
            scoringConfig: carrying(g.item, gradedScoring),
            reviewPolicy: {
              normal: { stages: [at(f, 'class'), at(f, 'dept')] },
              escalation: { stages: [at(f, 'dept')] },
            },
          }
          const asked = yield* Effect.exit(
            assessment.updateItem(f.t, g.item.id, { config: repriced, reason: '加一级' }, admin),
          )
          // a policy change still asks what to do with the open round; what
          // it must not do is refuse the save over the determinations
          return errorOf<{ issues?: readonly { reason: string }[] }>(asked)
        }),
      ),
    )

    expect(result?.issues).toBeUndefined()
  })
})
