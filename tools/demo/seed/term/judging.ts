import { Effect } from 'effect'
import { principalOf } from '../context.ts'
import type { Student } from '../world.ts'
import type { TermSetting } from './setting.ts'

// Who can decide a round of a term now.

export const makeJudging = (term: TermSetting) => {
  const { world, assessment, t, lead, counsellors } = term

  const candidatesFor = (stageId: string, student: Student): string[] => {
    switch (stageId) {
      case 'class':
        return (world.classLeads.get(student.classKey) ?? []).filter((id) => id !== student.id)
      case 'majors':
        return world.majorLeads.filter((id) => id !== student.id)
      case 'grade':
        return [world.gradeLead]
      default:
        return counsellors.map((one) => one.userId)
    }
  }

  /** the first person at the round's current step who may decide it, with the round as they see it */
  const judgeOf = (instanceId: string, student: Student) =>
    Effect.gen(function* () {
      const any = yield* assessment.getReviewInstance(t, instanceId, lead)
      if (any.state !== 'active') return null
      for (const userId of candidatesFor(any.chain.stageId, student)) {
        const as = principalOf(t, userId)
        const seen = yield* Effect.result(assessment.getReviewInstance(t, instanceId, as))
        if (seen._tag === 'Success' && seen.success.capabilities.canDecide) {
          return { as, round: seen.success }
        }
      }
      return null
    })

  return judgeOf
}

export type JudgeOf = ReturnType<typeof makeJudging>
/** somebody who may decide a round, and the round as they see it */
export type Judge = NonNullable<Effect.Success<ReturnType<JudgeOf>>>
