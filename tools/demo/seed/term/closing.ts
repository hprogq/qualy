import { Effect } from 'effect'
import { APPEAL_REASONS } from '../../catalog.ts'
import { addMinutes, awake } from '../context.ts'
import type { Filing } from './filing.ts'
import type { JudgeOf } from './judging.ts'
import type { Reviewing } from './reviewing.ts'
import type { TermSetting } from './setting.ts'

// The end of a term: its appeals, whatever is still open settled, and the
// batch archived.

export const appealResults = (term: TermSetting, { decideEscalated }: Reviewing) => {
  const { plan, random, assessment, t, at, queue, asStudent, filed } = term

  queue.at(at(9, '09:30'), 'appeals', () =>
    Effect.sync(() => {
      const rejected = filed.filter(
        (one) => one.status === 'rejected' && !one.revised && !one.scripted,
      )
      const approved = filed.filter(
        (one) =>
          one.status === 'approved' &&
          !one.scripted &&
          ['campus', 'competition', 'sport'].includes(one.claim.item),
      )
      const wanted = Math.min(plan.appeals, rejected.length + approved.length)
      const missing = Math.min(rejected.length, Math.round(wanted * 0.8))
      const picks = [
        ...[...rejected]
          .sort(() => random.next() - 0.5)
          .slice(0, missing)
          .map((entry) => ({ entry, kind: 'missing' as const })),
        ...[...approved]
          .sort(() => random.next() - 0.5)
          .slice(0, wanted - missing)
          .map((entry) => ({ entry, kind: 'wrong' as const })),
      ]
      for (const { entry, kind } of picks) {
        const filedAt = addMinutes(at(9, '10:00'), random.int(0, 55 * 60))
        queue.at(filedAt, 'appeal', () =>
          Effect.gen(function* () {
            if (entry.appealed) return
            const round = yield* Effect.result(
              assessment.appealEntry(
                t,
                entry.entryId,
                { reason: random.pick(APPEAL_REASONS[kind]) },
                asStudent(entry.student),
              ),
            )
            if (round._tag === 'Failure') return
            entry.appealed = true
            entry.instanceId = round.success.id
            const accept = random.chance(kind === 'missing' ? 0.72 : 0.6)
            queue.at(
              awake(addMinutes(queue.now, random.int(6 * 60, 30 * 60))),
              'appeal-review',
              () => decideEscalated(entry, kind, accept),
            )
          }),
        )
      }
    }),
  )
}

/** whatever is still open at the end is settled before archiving */
export const closeTerm = (
  term: TermSetting,
  judgeOf: JudgeOf,
  { answer }: Filing,
  { approve }: Reviewing,
) => {
  const { assessment, t, lead, at, batch, queue, currentRoundOf, filed } = term

  queue.at(at(12, '20:00'), 'sweep', () =>
    Effect.gen(function* () {
      for (const entry of filed) {
        // whatever round the claim stands on now: an episode or a route
        // change may have opened one this list never heard of
        const current = yield* currentRoundOf(entry.entryId)
        if (current === null) continue
        entry.instanceId = current
        const round = yield* assessment.getReviewInstance(t, entry.instanceId, lead)
        if (round.state === 'completed') continue
        if (round.state === 'awaiting_supplement') yield* answer(entry, false)
        for (let step = 0; step < 6; step++) {
          const judge = yield* judgeOf(entry.instanceId, entry.student)
          if (judge === null) break
          yield* approve(entry, judge, 0)
          const after = yield* assessment.getReviewInstance(t, entry.instanceId, lead)
          if (after.state !== 'active') break
        }
      }
    }),
  )
  queue.at(at(13, '10:06'), 'archive', () =>
    Effect.asVoid(assessment.setBatchStatus(t, batch.id, { status: 'archived' }, lead)),
  )
}
