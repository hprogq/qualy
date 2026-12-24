import { Effect } from 'effect'
import type { Principal } from '@qualy/rbac-contract'
import { answerAsk, type Ask, askFor, requestAsk } from '../asks.ts'
import { addMinutes, awake, principalOf } from '../context.ts'
import { stageProof } from '../files.ts'
import { PAPERS } from '../papers.ts'
import { randomStream } from '../random-stream.ts'
import { decideReviewAtCurrentStage } from '../review-stage.ts'
import { ESCALATE_REASONS } from '../term/plan.ts'
import type { Student } from '../world.ts'
import { approval, type Form, type JudgeFor } from './judging.ts'
import { DAY, type Filed, type SelectionSetting } from './setting.ts'

// Claims filed in the selection and reviewed as they come.

export const makeFiling = (setting: SelectionSetting, judgeFor: JudgeFor) => {
  const { now, assessment, t, batch, items, participants, queue, filed } = setting

  /**
   * Asks for what `ask` names. Most answer within a day or two and are
   * looked at again; the rest are still out when the story stops.
   */
  const askAndWait = (entry: Filed, ask: Ask, as: Principal) =>
    Effect.gen(function* () {
      const random = entry.random
      yield* requestAsk(t, entry.instanceId!, ask, as)
      entry.asked = ask
      const answered = addMinutes(queue.now, random.int(4 * 60, 36 * 60))
      if (random.chance(0.65) && answered.getTime() < now.getTime() - 1.5 * DAY) {
        queue.at(answered, 'supplement-answer', () =>
          Effect.gen(function* () {
            const sent = yield* answerAsk({
              tenantId: t,
              batchId: batch.id,
              itemId: items.get(entry.item)!.id,
              instanceId: entry.instanceId!,
              ask,
              as: principalOf(t, entry.student.id),
            })
            if (!sent) return
            const again = awake(addMinutes(queue.now, random.int(3 * 60, 20 * 60)))
            if (again.getTime() < now.getTime() - DAY)
              queue.at(again, 'review', () => decide(entry))
          }),
        )
      }
    })

  const decide = (entry: Filed): Effect.Effect<void, unknown, unknown> =>
    Effect.gen(function* () {
      const random = entry.random
      if (entry.instanceId === null) return
      const judge = yield* judgeFor(entry.instanceId)
      if (judge === null) return
      const roll = random.next()
      const form = judge.round.recognitionForm as Form
      // A qualifying paper is judged for being whole: the whole one passes,
      // and the one lacking something is asked for it or refused for it.
      // Once an ask in the round is answered, what it lacked has come in.
      const paper = PAPERS[entry.item]
      if (paper !== undefined) {
        const ask = askFor(entry)
        const answered = judge.round.supplements.some((one) => one.status === 'answered')
        if (ask === undefined || answered) {
          yield* decideReviewAtCurrentStage(
            assessment,
            t,
            entry.instanceId,
            approval(form),
            judge.as,
          )
          return
        }
        const canAsk = judge.round.actions.supplement.state === 'available'
        if (canAsk && (paper.refusal === undefined || roll < 0.65)) {
          yield* askAndWait(entry, ask, judge.as)
          return
        }
        if (paper.refusal === undefined) return
        yield* decideReviewAtCurrentStage(
          assessment,
          t,
          entry.instanceId,
          { decision: 'reject', ...paper.refusal },
          judge.as,
        )
        return
      }
      if (entry.proof === 'competition-6' && roll < 0.65) {
        yield* decideReviewAtCurrentStage(
          assessment,
          t,
          entry.instanceId,
          {
            decision: 'reject',
            reason: '证明材料无法清晰辨识',
            comment: '证书照片模糊，无法辨认奖项等级，请重新拍摄后提交',
          },
          judge.as,
        )
        return
      }
      // a few contested awards go up to the college working group; the
      // lead settles most of them, the latest are still waiting
      if (
        roll < 0.16 &&
        (entry.item === 'competition' || entry.item === 'research') &&
        judge.round.chain.stageId === 'counsellor' &&
        judge.round.actions.escalate.state === 'available'
      ) {
        yield* decideReviewAtCurrentStage(
          assessment,
          t,
          entry.instanceId,
          {
            decision: 'escalate',
            reason: random.pick(ESCALATE_REASONS),
            comment: '请学院推免工作组核定',
          },
          judge.as,
        )
        const settled = awake(addMinutes(queue.now, random.int(6 * 60, 48 * 60)))
        if (random.chance(0.5) && settled.getTime() < now.getTime() - DAY)
          queue.at(settled, 'review', () => decide(entry))
        return
      }
      const ask = askFor(entry)
      if (
        roll < 0.21 &&
        ask !== undefined &&
        judge.round.actions.supplement.state === 'available'
      ) {
        yield* askAndWait(entry, ask, judge.as)
        return
      }
      yield* decideReviewAtCurrentStage(assessment, t, entry.instanceId, approval(form), judge.as)
    })

  const filingCounts = new Map<string, number>()
  const file = (
    student: Student,
    item: string,
    payload: Record<string, unknown>,
    proofAsset: string,
    filename: string,
    submit: boolean,
    waiting = false,
  ) =>
    Effect.gen(function* () {
      const filingKey = `${student.number}:${item}`
      const occurrence = filingCounts.get(filingKey) ?? 0
      filingCounts.set(filingKey, occurrence + 1)
      const random = randomStream('selection', 'review', student.number, item, occurrence)
      const target = items.get(item)!
      const me = principalOf(t, student.id)
      const attachment = yield* stageProof(t, batch.id, target.id, proofAsset, filename, me)
      const entry = yield* assessment.createEntry(
        t,
        {
          itemId: target.id,
          participantId: participants.get(student.id)!,
          payload: { ...payload, proof: [attachment] },
        },
        me,
      )
      const state: Filed = {
        entryId: entry.id,
        student,
        item,
        payload,
        proof: proofAsset,
        instanceId: null,
        scripted: waiting,
        asked: null,
        attachments: [attachment],
        random,
      }
      filed.push(state)
      if (!submit) return state
      const sent = yield* assessment.setEntryStatus(t, entry.id, 'in_review', me)
      state.instanceId = sent.currentReviewInstanceId ?? null
      // reviewed in the day, within a few days - unless it came in during
      // the last few, where the queue is still working through it now
      const when = awake(addMinutes(queue.now, random.int(8 * 60, 4 * 24 * 60)))
      if (!waiting && when.getTime() < now.getTime() - 2.5 * DAY)
        queue.at(when, 'review', () => decide(state))
      return state
    })

  return { file, decide }
}

export type Filing = ReturnType<typeof makeFiling>
