import { Effect } from 'effect'
import { sql } from 'kysely'
import { runSql } from '@qualy/plugin-database/testkit'
import type { Principal } from '@qualy/rbac-contract'
import { askFor } from '../asks.ts'
import { addMinutes, awake } from '../context.ts'
import { reviewAtRandom } from '../random-review.ts'
import { decideReviewAtCurrentStage } from '../review-stage.ts'
import type { Filing } from './filing.ts'
import type { Judge, JudgeOf } from './judging.ts'
import { ESCALATE_REASONS } from './plan.ts'
import type { Filed, TermSetting } from './setting.ts'

// How the claims of a term are judged: as they come on the ordinary route,
// and up the ladder of the escalation route.

/** a reviewer's correction of one determined value, where the question has one worth correcting */
const corrected = (entry: Filed, seed: Readonly<Record<string, unknown>>) => {
  const values = { ...seed }
  const keys = Object.keys(values)
  const find = (predicate: (value: unknown) => boolean) =>
    keys.find((key) => predicate(values[key]))
  switch (entry.claim.item) {
    case 'campus': {
      const key = find(
        (value) => typeof value === 'string' && /^[01](\.\d+)?$/.test(value) && Number(value) > 0.2,
      )
      if (key === undefined) return null
      values[key] = '0.2'
      return { values, comment: '经核对，该活动公布的参与分为 0.2 分' }
    }
    case 'competition': {
      const key = find((value) => typeof value === 'number')
      if (key === undefined) return null
      values[key] = Math.min((values[key] as number) + 1, 20)
      return { values, comment: '证书所载名次与申报不符，按证书认定' }
    }
    case 'sport': {
      const key = find((value) => typeof value === 'boolean')
      if (key === undefined || values[key] === true) return null
      values[key] = true
      return { values, comment: '该项目为集体项目，按集体项目认定' }
    }
    default:
      return null
  }
}

export const makeReviewing = (
  term: TermSetting,
  judgeOf: JudgeOf,
  { askOn, answer, revise }: Filing,
) => {
  const { random, assessment, t, lead, deadline, queue } = term

  // reviewers decide in the day, whenever the claim came in
  const review = (entry: Filed, when: Date) =>
    queue.at(awake(when), 'review', () => decideNormal(entry))

  const decideNormal = (entry: Filed): Effect.Effect<void, unknown, unknown> =>
    Effect.gen(function* () {
      const instanceId = entry.instanceId
      if (instanceId === null) return
      yield* reviewAtRandom({
        judge: judgeOf(instanceId, entry.student),
        random,
        queue,
        deadline,
        refuse: (judge, rejection) =>
          Effect.gen(function* () {
            yield* decideReviewAtCurrentStage(
              assessment,
              t,
              instanceId,
              { decision: 'reject', reason: rejection.reason, comment: rejection.comment },
              judge.as,
            )
            entry.status = 'rejected'
          }),
        standing: () =>
          Effect.map(
            runSql(sql`select status from entries where id = ${entry.entryId}`),
            (found) => (found as { rows: { status: string }[] }).rows[0]?.status,
          ),
        refile: () => revise(entry),
        otherwise: (judge, roll) => carryOn(entry, instanceId, judge, roll),
      })
    })

  /** what the random review does with a first-route round it does not refuse */
  const carryOn = (
    entry: Filed,
    instanceId: string,
    judge: Judge,
    roll: number,
  ): Effect.Effect<void, unknown, unknown> =>
    Effect.gen(function* () {
      if (roll < 0.095 && judge.round.actions.escalate.state === 'available') {
        yield* decideReviewAtCurrentStage(
          assessment,
          t,
          instanceId,
          {
            decision: 'escalate',
            reason: random.pick(ESCALATE_REASONS),
            comment: '请专业负责人核定',
          },
          judge.as,
        )
        queue.at(awake(addMinutes(queue.now, random.int(8 * 60, 40 * 60))), 'escalated', () =>
          decideEscalated(entry, 'claim'),
        )
        return
      }
      // only where the question has an ask of its own that fits the claim
      const ask = askFor({
        item: entry.claim.item,
        payload: entry.payload,
        proof: entry.pictures[0]!,
      })
      if (
        roll < 0.105 &&
        ask !== undefined &&
        judge.round.actions.supplement.state === 'available'
      ) {
        yield* askOn(entry, ask, judge.as)
        queue.at(addMinutes(queue.now, random.int(3 * 60, 20 * 60)), 'supplement-answer', () =>
          answer(entry),
        )
        return
      }
      yield* approve(entry, judge, 0.04)
      // a route with more than one step: the next one looks at it later
      const after = yield* assessment.getReviewInstance(t, instanceId, lead)
      if (after.state === 'active')
        review(entry, addMinutes(queue.now, random.int(2 * 60, 20 * 60)))
    })

  /** approves, now and then correcting what the student filed */
  const approve = (
    entry: Filed,
    judge: { as: Principal; round: { recognitionForm: unknown } },
    correctRate: number,
    /** what the judge says when approving what was already determined */
    note?: string,
  ) =>
    Effect.gen(function* () {
      const form = judge.round.recognitionForm as {
        fields: readonly { id: string }[]
        seed: Readonly<Record<string, unknown>>
        locked: { values: Readonly<Record<string, unknown>> } | null
      } | null
      // a panel's determination is fixed by its first approving seat; the
      // others agree to that one or not at all
      const locked = form?.locked ?? null
      const correction =
        form !== null && form.fields.length > 0 && locked === null && random.chance(correctRate)
          ? corrected(entry, form.seed)
          : null
      const asks = form !== null && form.fields.length > 0
      const said = note === undefined ? {} : { comment: note }
      yield* decideReviewAtCurrentStage(
        assessment,
        t,
        entry.instanceId!,
        !asks
          ? { decision: 'approve', ...said }
          : correction === null
            ? {
                decision: 'approve',
                ...said,
                recognition: { values: { ...(locked?.values ?? form.seed) } },
              }
            : {
                decision: 'approve',
                comment: correction.comment,
                recognition: { values: correction.values, reason: correction.comment },
              },
        judge.as,
      ).pipe(
        Effect.tapError(() =>
          Effect.sync(() =>
            console.error(
              'approve refused',
              entry.claim.item,
              JSON.stringify(form),
              JSON.stringify(entry.claim.payload),
            ),
          ),
        ),
      )
      entry.status = 'approved'
    })

  /**
   * The escalation ladder: the major leads together, then the grade lead,
   * then a counsellor. `missing` is an appeal against a refusal, `wrong`
   * one against what an approval determined.
   */
  const decideEscalated = (
    entry: Filed,
    why: 'claim' | 'missing' | 'wrong',
    accept = true,
  ): Effect.Effect<void, unknown, unknown> =>
    Effect.gen(function* () {
      for (let step = 0; step < 8; step++) {
        const judge = yield* judgeOf(entry.instanceId!, entry.student)
        if (judge === null) return
        const stage = judge.round.chain.stageId
        const last = stage === 'counsellor'
        if (!accept && !last && judge.round.actions.escalate.state === 'available') {
          yield* decideReviewAtCurrentStage(
            assessment,
            t,
            entry.instanceId!,
            {
              decision: 'escalate',
              reason: '认定标准存在争议',
              comment: '意见不一致，提交上级复核',
            },
            judge.as,
          )
          continue
        }
        if (!accept && last && why === 'wrong') {
          // Not granting an appeal against an approval upholds it: the
          // approval stands on what it determined. A refusal here would
          // revoke it instead, taking the approval away.
          yield* approve(entry, judge, 0, '经复核，原认定无误，予以维持')
          return
        }
        if (!accept && last) {
          yield* decideReviewAtCurrentStage(
            assessment,
            t,
            entry.instanceId!,
            {
              decision: 'reject',
              reason: '现有材料不足以支持申报内容',
              comment:
                why === 'missing'
                  ? '经复核，所附材料仍不能证明该项符合加分条件，维持原决定'
                  : '经复核，材料不足以支持申报内容',
            },
            judge.as,
          )
          entry.status = 'rejected'
          return
        }
        yield* approve(entry, judge, why === 'claim' ? 0.1 : 0)
        // a panel approves seat by seat; the round moves on only when all have
        const after = yield* assessment.getReviewInstance(t, entry.instanceId!, lead)
        if (after.state !== 'active') return
      }
    })

  return { review, approve, decideEscalated }
}

export type Reviewing = ReturnType<typeof makeReviewing>
