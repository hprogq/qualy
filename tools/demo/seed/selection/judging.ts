import { Effect } from 'effect'
import { principalOf } from '../context.ts'
import type { SelectionSetting } from './setting.ts'

// Who can decide a round of the selection now, and approving what it shows.

export type Form = {
  fields: readonly { id: string }[]
  seed: Record<string, unknown>
  locked: { values: Record<string, unknown> } | null
} | null
export const approval = (form: Form) =>
  form === null || form.fields.length === 0
    ? { decision: 'approve' as const }
    : {
        decision: 'approve' as const,
        recognition: { values: { ...(form.locked?.values ?? form.seed) } },
      }

export const makeJudging = (setting: SelectionSetting) => {
  const { world, assessment, t, lead, counsellors, teachers, filed } = setting

  const judgeFor = (instanceId: string) =>
    Effect.gen(function* () {
      const seen = yield* assessment.getReviewInstance(t, instanceId, lead)
      if (seen.state !== 'active') return null
      const subject = filed.find((one) => one.instanceId === instanceId)?.student
      const pool =
        seen.chain.stageId === 'counsellor'
          ? counsellors
          : seen.chain.stageId === 'lead'
            ? [lead]
            : seen.chain.stageId === 'class' || seen.chain.stageId === 'class-panel'
              ? (world.classLeads.get(subject?.classKey ?? '') ?? []).map((id) =>
                  principalOf(t, id),
                )
              : teachers.map((one) => principalOf(t, one.id))
      for (const as of pool) {
        const view = yield* Effect.result(assessment.getReviewInstance(t, instanceId, as))
        if (view._tag === 'Success' && view.success.capabilities.canDecide)
          return { as, round: view.success }
      }
      return null
    })

  return judgeFor
}

export type JudgeFor = ReturnType<typeof makeJudging>
