import type { ResponseWithin } from '../../../review/terms.ts'

// What a save of a question in use would do to the claims there are, and what
// whoever saves chooses for them.
//
// What happens to the claims its form cannot be read by any more, and what
// happens to the reviews under way, have different right answers, so they are
// two choices: one for both would force a guess on whichever was not being
// thought about.

export interface ChangeImpact {
  readonly impactToken: string
  readonly form: {
    readonly changed: boolean
    readonly inReview: { readonly total: number; readonly incompatible: number }
    readonly approved: { readonly total: number; readonly incompatible: number }
  }
  readonly review: {
    readonly changed: boolean
    readonly open: number
    readonly blocked: number
    readonly sameStageMappable: number
    readonly stageRemoved: number
    /** mappable rounds whose walked-so-far differs under the new policy */
    readonly pastChanged: number
  }
  /** what the new arithmetic makes of the determinations in force; read-only */
  readonly scoring: {
    readonly changed: boolean
    readonly approved: {
      readonly total: number
      readonly comparable: number
      readonly amountChanged: number
      readonly refused: number
      readonly executionFailed: number
      readonly baselineFailed: number
    }
    readonly derived: null | {
      readonly comparable: boolean
      readonly amountChanged: boolean
      readonly refused: boolean
      readonly executionFailed: boolean
      readonly baselineFailed: boolean
    }
  }
}

export interface ChangeEffects {
  impactToken: string
  form?: { inReview: 'keep' | 'return'; approved: 'keep' | 'return'; within?: ResponseWithin }
  review?: {
    open: 'keep' | 'reroute-blocked' | 'reroute-all'
    missingCurrentStage: 'refuse' | 'restart-route'
    landing?: 'current-stage' | 'route-start'
  }
}

/** which of it has to be chosen, and what is only told */
export const asked = ({ form, review, scoring }: ChangeImpact) => ({
  form: form.changed && form.inReview.incompatible + form.approved.incompatible > 0,
  review: review.changed && review.open > 0,
  // the points of what has passed change with the question, and there is
  // nothing to pick; what the rule in force cannot score at all is told too,
  // for whoever reads it is the one changing that rule
  scoring:
    scoring.changed &&
    (scoring.approved.amountChanged > 0 ||
      scoring.derived?.amountChanged === true ||
      scoring.approved.baselineFailed > 0 ||
      scoring.derived?.baselineFailed === true),
})
