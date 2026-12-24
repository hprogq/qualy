import { Effect } from 'effect'
import type { Claim } from '../claims.ts'
import { addMinutes, awake } from '../context.ts'
import { decideReviewAtCurrentStage } from '../review-stage.ts'
import type { Judge, JudgeOf } from './judging.ts'
import type { Filed, TermSetting } from './setting.ts'

// Decisions somebody wrote out: what a judge says of a claim whose story is
// told step by step.

export type Verdict =
  | {
      readonly kind: 'approve'
      /** filed values the judge determines differently, by field */
      readonly override?: Readonly<Record<string, unknown>>
      readonly comment?: string
    }
  | { readonly kind: 'reject'; readonly reason: string; readonly comment: string }

export const makeDeciding = (term: TermSetting, judgeOf: JudgeOf) => {
  const { plan, assessment, t, lead, queue, itemOf } = term

  /** approves, with the listed filed fields determined as given */
  const approveWith = (
    entry: Filed,
    judge: Judge,
    override: Readonly<Record<string, unknown>> | undefined,
    comment: string | undefined,
  ) =>
    Effect.gen(function* () {
      const form = judge.round.recognitionForm
      const said = comment === undefined ? {} : { comment }
      if (form === null || form.fields.length === 0) {
        yield* decideReviewAtCurrentStage(
          assessment,
          t,
          entry.instanceId!,
          { decision: 'approve', ...said },
          judge.as,
        )
        return
      }
      const values: Record<string, unknown> = { ...(form.locked?.values ?? form.seed) }
      let changed = false
      if (override !== undefined && form.locked === null) {
        for (const [id, key] of Object.entries(form.sources)) {
          if (Object.hasOwn(override, key) && values[id] !== override[key]) {
            values[id] = override[key]
            changed = true
          }
        }
      }
      yield* decideReviewAtCurrentStage(
        assessment,
        t,
        entry.instanceId!,
        {
          decision: 'approve',
          ...said,
          recognition: changed && comment !== undefined ? { values, reason: comment } : { values },
        },
        judge.as,
      )
    })

  /**
   * One decision at the step judging the claim now; the next step, if the
   * round goes on, a few hours later. Every step says the same thing: a
   * contested claim that is granted is agreed with on the way up.
   */
  const walk = (
    entry: Filed,
    verdict: Verdict,
    gapMinutes: number,
  ): Effect.Effect<void, unknown, unknown> =>
    Effect.gen(function* () {
      const judge = yield* judgeOf(entry.instanceId!, entry.student)
      if (judge === null) {
        console.warn(`WARNING: nobody can decide the persona's ${entry.claim.item} claim now`)
        return
      }
      if (verdict.kind === 'approve') {
        yield* approveWith(entry, judge, verdict.override, verdict.comment)
      } else {
        yield* decideReviewAtCurrentStage(
          assessment,
          t,
          entry.instanceId!,
          { decision: 'reject', reason: verdict.reason, comment: verdict.comment },
          judge.as,
        )
      }
      const after = yield* assessment.getReviewInstance(t, entry.instanceId!, lead)
      if (after.state === 'active') {
        queue.at(awake(addMinutes(queue.now, gapMinutes)), 'episode', () =>
          walk(entry, verdict, gapMinutes),
        )
        return
      }
      entry.status = after.outcome === 'approved' ? 'approved' : 'rejected'
    })

  /** the values a claim stands determined on, with the listed filed fields changed */
  const determinedWith = (entry: Filed, override: Readonly<Record<string, unknown>>) =>
    Effect.gen(function* () {
      const view = yield* assessment.getEntry(t, entry.entryId, lead)
      const values: Record<string, unknown> = { ...view.recognition?.values }
      const stored = (yield* assessment.getItem(t, itemOf(entry.claim.item).id, lead))
        .currentRevision!.scoringConfig as {
        recognitions?: Record<string, { defaultFromFieldId: string | null }>
      }
      for (const [id, recognition] of Object.entries(stored.recognitions ?? {})) {
        const key = recognition.defaultFromFieldId
        if (key !== null && Object.hasOwn(override, key)) values[id] = override[key]
      }
      return values
    })

  const materialDay = (days: number) =>
    new Date(new Date(`${plan.material.start}T00:00:00Z`).getTime() + days * 86_400_000)
      .toISOString()
      .slice(0, 10)
  /** a competition claim carries its award day inside the term's window */
  const dated = (claim: Claim): Claim =>
    claim.item === 'competition' && claim.payload['awarded-on'] === undefined
      ? { ...claim, payload: { ...claim.payload, 'awarded-on': materialDay(47) } }
      : claim

  return { approveWith, walk, determinedWith, dated }
}

export type Deciding = ReturnType<typeof makeDeciding>
