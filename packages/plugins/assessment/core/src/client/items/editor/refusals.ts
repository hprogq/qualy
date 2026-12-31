import type {
  BatchNotFound,
  BatchReadOnly,
  ItemActionRefused,
  ItemChangeDecisionRequired,
  ItemConfigInvalid,
  ItemNotFound,
  ItemRevisionConflict,
  ItemScoringIncompatible,
  ScoringUnavailable,
} from '../../../errors.ts'
import type { ChangeImpact } from '../setup/impact.ts'
import { scoringIncompatibleValues } from '../scoring-refusals.ts'
import type { ServerIssue } from './draft/server-issues.ts'
import * as m from '#messages'

// What a refused save or publication means for the question it was about.
//
// Four different things come back as a refusal and only one of them is bad
// news. A change to a running round may need a reason, or a decision on what
// stands under it: those are asked for. A configuration the server will not
// take names the places in it. And what is left - somebody else saved first,
// the round was archived, the scoring service is down - has no place on the
// form, so it is said at the top of it.

/** what happened, where the form has no row to pin it on */
export type Refused =
  | { kind: 'conflict' | 'voided' | 'read-only' | 'gone' | 'full' | 'scoring' }
  | { kind: 'incompatible' | 'other'; words: string }
  | { kind: 'loose'; reasons: readonly string[] }

/** what a save has to be told besides the question itself */
export interface Asking {
  /** what it does to the claims there are; null where it does nothing to them */
  readonly impact: ChangeImpact | null
  /** it is not saved without saying why */
  readonly reasonRequired: boolean
}

export type Refusal =
  | { kind: 'asking'; asking: Asking }
  | { kind: 'issues'; issues: readonly ServerIssue[] }
  | { kind: 'notice'; refused: Refused }

export type QuestionFailure =
  | BatchNotFound
  | BatchReadOnly
  | ItemActionRefused
  | ItemChangeDecisionRequired
  | ItemConfigInvalid
  | ItemNotFound
  | ItemRevisionConflict
  | ItemScoringIncompatible
  | ScoringUnavailable

/** what putting a saved question to use can be refused for */
export type PublishFailure = Exclude<QuestionFailure, BatchNotFound | ItemChangeDecisionRequired>

/** why a question was not put to use, as one line where there is no form to show it on */
export const whyNotPublished = (error: PublishFailure): string => {
  switch (error._tag) {
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return m.error_batchReadOnly()
    case 'ASSESSMENT_ITEM_ACTION_REFUSED':
      return m.error_itemActionRefused()
    case 'ASSESSMENT_ITEM_CONFIG_INVALID':
      return m.items_fixCount({ count: error.issues.length })
    case 'ASSESSMENT_ITEM_NOT_FOUND':
      return m.error_itemNotFound()
    case 'ASSESSMENT_ITEM_REVISION_CONFLICT':
      return m.items_failConflictTitle()
    case 'ASSESSMENT_ITEM_SCORING_INCOMPATIBLE':
      return m.error_itemScoringIncompatible(scoringIncompatibleValues(error))
    case 'ASSESSMENT_SCORING_UNAVAILABLE':
      return m.error_scoringUnavailable()
  }
}

const notice = (refused: Refused): Refusal => ({ kind: 'notice', refused })

export const readRefusal = (error: QuestionFailure): Refusal => {
  switch (error._tag) {
    case 'ASSESSMENT_BATCH_NOT_FOUND':
      return notice({ kind: 'other', words: m.error_batchNotFound() })
    case 'ASSESSMENT_BATCH_READ_ONLY':
      return notice({ kind: 'read-only' })
    case 'ASSESSMENT_ITEM_ACTION_REFUSED':
      return notice({ kind: 'other', words: m.error_itemActionRefused() })
    case 'ASSESSMENT_ITEM_NOT_FOUND':
      return notice({ kind: 'gone' })
    case 'ASSESSMENT_ITEM_REVISION_CONFLICT':
      return notice({ kind: 'conflict' })
    case 'ASSESSMENT_ITEM_SCORING_INCOMPATIBLE':
      return notice({
        kind: 'incompatible',
        words: m.error_itemScoringIncompatible(scoringIncompatibleValues(error)),
      })
    case 'ASSESSMENT_SCORING_UNAVAILABLE':
      return notice({ kind: 'scoring' })
    case 'ASSESSMENT_ITEM_CHANGE_DECISION_REQUIRED': {
      const { impactToken, form, review, scoring, reasonRequired } = error
      return {
        kind: 'asking',
        asking: { impact: { impactToken, form, review, scoring }, reasonRequired },
      }
    }
    case 'ASSESSMENT_ITEM_CONFIG_INVALID': {
      const says = (reason: string) => error.issues.some((one) => one.reason === reason)
      // a live change with no reason given is asked for one, not told off
      if (says('reason-required')) {
        return { kind: 'asking', asking: { impact: null, reasonRequired: true } }
      }
      if (says('item-revision-conflict')) return notice({ kind: 'conflict' })
      if (says('item-voided')) return notice({ kind: 'voided' })
      if (says('too-many-items')) return notice({ kind: 'full' })
      // the time given with what goes back is no longer one the round gives
      if (error.issues.some((one) => one.path === 'effects.form.within')) {
        return notice({ kind: 'other', words: m.deadline_gone() })
      }
      return { kind: 'issues', issues: error.issues }
    }
  }
}
