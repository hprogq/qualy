import { Effect } from 'effect'
import { type Assessment, PRESET_REASONS } from '@qualy/plugin-assessment/testkit'

type Service = Effect.Success<typeof Assessment>

type Decision = Parameters<Service['decideReview']>[2]

/** the product's own reason of these words: the scenes are written in them */
const named = (decision: Decision['decision'], words: string | undefined) => {
  if (words === undefined || decision === 'approve') return {}
  const reason = PRESET_REASONS[decision].find((one) => one.label === words)
  if (reason === undefined) throw new Error(`the product has no reason to ${decision}: ${words}`)
  return { reasonId: reason.id }
}

/** Demo actions are formed from the current round, like the review workbench. */
export const decideReviewAtCurrentStage = (
  assessment: Service,
  tenantId: string,
  instanceId: string,
  { reason, ...input }: Omit<Decision, 'expectedStage' | 'reasonId'> & { readonly reason?: string },
  as: Parameters<Service['decideReview']>[3],
) =>
  Effect.flatMap(assessment.getReviewInstance(tenantId, instanceId, as), (review) =>
    assessment.decideReview(
      tenantId,
      instanceId,
      { ...input, ...named(input.decision, reason), expectedStage: review.chain },
      as,
    ),
  )

export const requestSupplementAtCurrentStage = (
  assessment: Service,
  tenantId: string,
  instanceId: string,
  input: Omit<Parameters<Service['requestSupplement']>[2], 'expectedStage'>,
  as: Parameters<Service['requestSupplement']>[3],
) =>
  Effect.flatMap(assessment.getReviewInstance(tenantId, instanceId, as), (review) =>
    assessment.requestSupplement(
      tenantId,
      instanceId,
      { ...input, expectedStage: review.chain },
      as,
    ),
  )
