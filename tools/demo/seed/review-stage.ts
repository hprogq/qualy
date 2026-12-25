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

/**
 * As long as the round lets anybody be given, or nothing where it sets no
 * deadlines: what a scene leaves waiting is still waiting when the
 * demonstration is opened, days after the story asked for it.
 */
export const longestTime = (
  assessment: Service,
  tenantId: string,
  batchId: string,
  as: Parameters<Service['getBatch']>[2],
) =>
  Effect.map(assessment.getBatch(tenantId, batchId, as), ({ response }) =>
    response === null || response.over
      ? null
      : ({ kind: 'days', days: response.terms.max } as const),
  )

export const requestSupplementAtCurrentStage = (
  assessment: Service,
  tenantId: string,
  instanceId: string,
  input: Omit<Parameters<Service['requestSupplement']>[2], 'expectedStage' | 'within'>,
  as: Parameters<Service['requestSupplement']>[3],
) =>
  Effect.gen(function* () {
    const review = yield* assessment.getReviewInstance(tenantId, instanceId, as)
    return yield* assessment.requestSupplement(
      tenantId,
      instanceId,
      {
        ...input,
        expectedStage: review.chain,
        within: yield* longestTime(assessment, tenantId, review.batchId, as),
      },
      as,
    )
  })
