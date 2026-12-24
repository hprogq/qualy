import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { SCRIPTED_APPEALS, type ScriptedAppeal } from '../../catalog.ts'
import { answerAsk, type Ask, askFor, requestAsk } from '../asks.ts'
import { principalOf } from '../context.ts'
import { stageProof } from '../files.ts'
import { decideReviewAtCurrentStage } from '../review-stage.ts'
import type { Student } from '../world.ts'
import type { Filing } from './filing.ts'
import { approval, type JudgeFor } from './judging.ts'
import type { Filed, SelectionSetting } from './setting.ts'

// What the demonstration accounts open onto, act by act.
//
// The student's own claims in every state a claim can be in, an ask
// answered with the file it named and a determination corrected; the
// class leads' desk of their class's conduct forms, with appeals sitting
// before the two of them; the counsellor's desk with refusals, asks, a
// re-examination and records made by hand; and the working group's desk
// with an appeal, a claim on its third round, a re-examination, a split
// class panel and an ask of its own still out.
//
// Whatever a text says was supplied was supplied: an ask names a file
// and its answer uploads one (asks.ts). An appeal only argues; when it
// needs new material, the step judging it asks for that inside the
// appeal.

export const makeActs = (setting: SelectionSetting, judgeFor: JudgeFor, { file }: Filing) => {
  const { options, personas, assessment, t, batch, items, participants, queue, filed } = setting

  const desk = principalOf(t, personas.counsellor)
  const scene = (at: Date, run: () => Effect.Effect<unknown, unknown, unknown>) =>
    queue.at(at, 'scene', () => Effect.asVoid(run()))
  const reviewing = options.stage !== 'entry'

  const pointerOf = (entry: Filed) =>
    Effect.gen(function* () {
      const found = (yield* runSql(
        sql`select current_review_instance_id as id from entries where id = ${entry.entryId}`,
      )) as { rows: { id: string | null }[] }
      entry.instanceId = found.rows[0]?.id ?? null
      return entry.instanceId
    })
  /** a decision by one named person, who must be able to make it now */
  const decideAs = (
    entry: Filed,
    as: Principal,
    said:
      | { decision: 'approve'; comment?: string }
      | { decision: 'reject' | 'escalate'; reason: string; comment: string },
  ) =>
    Effect.gen(function* () {
      const round = yield* pointerOf(entry)
      const view = yield* assessment.getReviewInstance(t, round!, as)
      if (!view.capabilities.canDecide) {
        return yield* Effect.die(new Error(`scene: ${entry.item} is not ${as.userId}'s to decide`))
      }
      const input_ =
        said.decision === 'approve' ? { ...approval(view.recognitionForm), ...said } : said
      yield* decideReviewAtCurrentStage(assessment, t, round!, input_, as)
    })
  /** the step judging now approves, unless it is `stop` */
  const passStep = (entry: Filed, stop?: string) =>
    Effect.gen(function* () {
      const round = yield* pointerOf(entry)
      if (round === null) return
      const judge = yield* judgeFor(round)
      if (judge === null || judge.round.chain.stageId === stop) return
      yield* decideReviewAtCurrentStage(
        assessment,
        t,
        round,
        approval(judge.round.recognitionForm),
        judge.as,
      )
    })
  /** asks for `ask`, or for what the claim's own question asks of it */
  const askAs = (entry: Filed, as: Principal, ask: Ask | undefined = askFor(entry)) =>
    Effect.gen(function* () {
      if (ask === undefined) {
        return yield* Effect.die(new Error(`scene: nothing to ask of ${entry.item}`))
      }
      const round = yield* pointerOf(entry)
      yield* requestAsk(t, round!, ask, as)
      entry.asked = ask
    })
  /** the student answers the last ask with the picture it names */
  const answerAs = (entry: Filed) =>
    Effect.gen(function* () {
      const ask = entry.asked
      if (ask === null) return yield* Effect.die(new Error('scene: no ask made'))
      const round = yield* pointerOf(entry)
      const sent = yield* answerAsk({
        tenantId: t,
        batchId: batch.id,
        itemId: items.get(entry.item)!.id,
        instanceId: round!,
        ask,
        as: principalOf(t, entry.student.id),
      })
      if (!sent) return yield* Effect.die(new Error('scene: no ask to answer'))
    })
  const appealAs = (entry: Filed, reason: ScriptedAppeal) =>
    Effect.asVoid(
      assessment.appealEntry(
        t,
        entry.entryId,
        { reason: SCRIPTED_APPEALS[reason] },
        principalOf(t, entry.student.id),
      ),
    )
  /**
   * Files the claim again, as the note says: with what it says changed,
   * or with a picture taken again in place of the one it cited. What is
   * not changed stays as it was, the files included.
   */
  const reviseAs = (
    entry: Filed,
    note: string,
    change: { readonly payload?: Record<string, unknown>; readonly replace?: string },
  ) =>
    Effect.gen(function* () {
      const me = principalOf(t, entry.student.id)
      const target = items.get(entry.item)!
      if (change.replace !== undefined) {
        const attachment = yield* stageProof(
          t,
          batch.id,
          target.id,
          change.replace,
          '重新拍摄-证明材料.jpg',
          me,
        )
        entry.attachments = [attachment]
        entry.proof = change.replace
      }
      entry.payload = { ...entry.payload, ...change.payload }
      yield* assessment.appendEntryRevision(
        t,
        entry.entryId,
        { payload: { ...entry.payload, proof: [...entry.attachments] }, note },
        me,
      )
      yield* assessment.setEntryStatus(t, entry.entryId, 'in_review', me)
      yield* pointerOf(entry)
    })
  /** files a claim a scene then follows, sent in unless `draft` */
  const fileFor = (
    held: Map<string, Filed>,
    key: string,
    student: Student,
    item: string,
    payload: Record<string, unknown>,
    proofAsset: string,
    filename: string,
    draft = false,
  ) =>
    Effect.map(file(student, item, payload, proofAsset, filename, !draft, true), (entry) => {
      held.set(key, entry)
    })
  /** one administrative fact about one applicant, recorded by hand */
  const recordOne = (
    key: string,
    student: Student,
    payload: Record<string, unknown>,
    basis: string,
    as: Principal,
  ) =>
    Effect.gen(function* () {
      const target = items.get(key)!
      const values = yield* determinationOf(target.id, payload, as)
      const request = {
        itemId: target.id,
        target: { kind: 'people' as const, participantIds: [participants.get(student.id)!] },
        payload,
        ...(Object.keys(values).length === 0 ? {} : { recognition: { values } }),
        basis,
      }
      const seen = yield* assessment.previewAdministrativeRecord(t, batch.id, request, as)
      yield* assessment.recordAdministrativeBatch(
        t,
        batch.id,
        {
          ...request,
          excludedParticipantIds: [],
          expectedTargetFingerprint: seen.targetFingerprint,
          idempotencyKey: randomUUID(),
        },
        as,
      )
    })
  /** each determined value of a question, from the filed field that would pre-fill it */
  const determinationOf = (itemId: string, filed: Record<string, unknown>, as: Principal) =>
    Effect.gen(function* () {
      const stored = (yield* assessment.getItem(t, itemId, as)).currentRevision!.scoringConfig as {
        recognitions?: Record<string, { defaultFromFieldId: string | null }>
      }
      return Object.fromEntries(
        Object.entries(stored.recognitions ?? {}).flatMap(([id, recognition]) =>
          recognition.defaultFromFieldId === null
            ? []
            : [[id, filed[recognition.defaultFromFieldId]]],
        ),
      )
    })
  const papersOf = (student: Student, item: string) =>
    filed.find((one) => one.student.id === student.id && one.item === item)!

  // the claims the scenes follow, by the names they give them
  const held = new Map<string, Filed>()
  const one = (key: string) => held.get(key)!

  return {
    desk,
    scene,
    reviewing,
    pointerOf,
    decideAs,
    passStep,
    askAs,
    answerAs,
    appealAs,
    reviseAs,
    fileFor,
    recordOne,
    determinationOf,
    papersOf,
    held,
    one,
  }
}

export type Acts = ReturnType<typeof makeActs>
