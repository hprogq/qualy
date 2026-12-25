import { Effect } from 'effect'
import { recognitionViewOf } from '../scoring/recognition-view.ts'
import type { RecognitionIssue } from '../scoring/recognition.ts'
import type { SupplementRow } from './supplement-db.ts'

// What a reviewer is shown, and what they may say back.

export interface ReviewInboxItem {
  readonly instanceId: string
  readonly entryId: string
  readonly batchId: string
  readonly batchName: string
  readonly itemId: string
  readonly itemTitle: string
  readonly participantId: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitId: string | null
  readonly unitName: string | null
  readonly roundNo: number
  readonly route: 'normal' | 'escalation'
  /**
   * The filing's own answers under the question's real labels, never prose.
   * A file field carries a count rather than a value; the browser says how
   * that reads.
   */
  readonly values: readonly {
    readonly label: string
    readonly value: string
    readonly files: number | null
  }[]
  readonly attachmentCount: number
  /** whether the person who filed answered an ask for more from this round */
  readonly supplemented: boolean
  readonly submittedAt: number
}

export interface ReviewStageView {
  readonly id: string
  readonly index: number
  /** a step still to come whose holders this reader is not told (§32.101) */
  readonly veiled: boolean
  /** the administrator's name for the step, when the policy carries one */
  readonly label: string | null
  readonly nodeName: string | null
  readonly roleNames: readonly string[]
  /**
   * who could act there today - the same question the queue asks; null when
   * this response did not resolve them, which an empty list would misreport
   * as an empty stage
   */
  readonly reviewers: readonly string[] | null
  readonly skipped: string | null
  /**
   * What a concluded sitting at this step said, judgment by judgment: the
   * next judge's evidence. Null where no sitting concluded, and always null
   * while one is open - a sealed ballot stays sealed (§32.66).
   */
  readonly opinions:
    | readonly {
        readonly who: string | null
        readonly decision: 'approve' | 'reject'
        readonly reason: string | null
        readonly comment: string | null
        readonly at: number
      }[]
    | null
}

export interface ReviewChainView {
  /** which of the two routes this round is walking */
  readonly route: 'normal' | 'escalation'
  /** the step it is standing at, by name */
  readonly stageId: string
  readonly normal: readonly ReviewStageView[]
  readonly escalation: readonly ReviewStageView[]
}

/**
 * One act of the workbench, offered or explained.
 *
 * The workbench draws all four acts at every sitting; what varies is
 * whether each may be taken now, and if not, why - which only this side
 * knows. `reason` is a stable code the browser translates; there is no
 * hidden state, because a reviewer standing at a round is owed the whole
 * map of what a reviewer can ever do.
 */
export interface ReviewActionView {
  readonly state: 'available' | 'blocked'
  readonly reason: 'no-route' | 'route-closed' | 'phase-closed' | 'route-end' | null
}

export interface ReviewActionsView {
  readonly approve: ReviewActionView
  readonly reject: ReviewActionView
  readonly escalate: ReviewActionView
  readonly supplement: ReviewActionView
  /**
   * Whether a rejection said here goes back to the person who filed.
   *
   * Said by the server because the rule is the server's: advice for the
   * filer rides only a rejection that reaches them, and a judge whose word
   * moves the round to the next one instead is refused it. Said at all
   * because the workbench was offering the suggestion grid anyway, and the
   * refusal arrived as a failed rejection naming a field nobody knew they
   * had filled.
   */
  readonly rejectionReturns: boolean
  /**
   * Whether an approval said here concludes the round. False at a middle
   * step of the escalation route, where approving is an opinion the next
   * step starts from, so the workbench does not present it as the verdict.
   */
  readonly approvalConcludes: boolean
}

/** one ask and its answer, as a reader sees them */
export type ReviewSupplementView = SupplementRow

export interface ReviewDetailView {
  readonly id: string
  readonly state: 'active' | 'blocked' | 'awaiting_supplement' | 'completed'
  readonly outcome: string | null
  readonly roundNo: number
  readonly entryId: string
  readonly batchId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly participantName: string
  readonly businessNo: string | null
  readonly unitName: string | null
  readonly unitPath: readonly (string | null)[]
  readonly submittedAt: number
  readonly completedAt: number | null
  readonly revision: {
    readonly revisionNo: number
    readonly payload: unknown
    readonly note: string | null
    readonly attachments: readonly { attachmentId: string; position: number }[]
  }
  readonly form: { readonly itemType: string; readonly formConfig: unknown }
  readonly chain: ReviewChainView
  /** the four acts, each offered or carrying the reason it is not */
  readonly actions: ReviewActionsView
  /** the surroundings a page read resolves; a decision response leaves it null */
  readonly context: ReviewContextView | null
  readonly events: readonly {
    readonly kind: string
    readonly actorId: string | null
    readonly actorName: string | null
    readonly reason: string | null
    readonly comment: string | null
    readonly suggestedPayload: unknown
    readonly recognition?: {
      readonly fields: readonly { readonly id: string; readonly schema: unknown }[]
      readonly values: Readonly<Record<string, unknown>>
      readonly reason: string | null
    }

    readonly at: number
  }[]
  /** what this round asked for beyond the filing, and what came back */
  readonly supplements: readonly ReviewSupplementView[]
  /**
   * The form this user fills or confirms if they approve now.
   *
   * Null means only "no form to act on here" - the contract is empty, the
   * round is not theirs to decide, or it is decided. It says NOTHING about
   * who may read a recognition; that is a product-permission question this
   * field deliberately does not answer, and a future read model will.
   */
  readonly recognitionForm: {
    readonly fields: readonly { readonly id: string; readonly schema: unknown }[]
    readonly seed: Readonly<Record<string, unknown>>
    /** what the filing says each determination should be, whatever the round opens on */
    readonly filed: Readonly<Record<string, unknown>>
    /** determination id -> the payload key of the filed field it takes its value from */
    readonly sources: Readonly<Record<string, string>>
    readonly locked: {
      readonly values: Readonly<Record<string, unknown>>
      readonly hash: string
    } | null
  } | null
  readonly capabilities: {
    readonly canDecide: boolean
    readonly canCancelSupplement: boolean
    readonly canAnswerSupplement: boolean
  }
}

/** one claim beside the judged one, whole, for reading it against the judged filing */
export interface ReviewSiblingView {
  readonly entryId: string
  readonly status: string
  readonly submittedAt: number
  readonly revision: {
    readonly revisionNo: number
    readonly payload: unknown
    readonly note: string | null
  }
  readonly form: { readonly itemType: string; readonly formConfig: unknown }
}

/** what stands around the judged filing, resolved only for page reads */
export interface ReviewContextView {
  /** the clause the question scores by, where it names one */
  readonly basis: string | null
  readonly worth: {
    readonly each: string | null
    readonly maxEntries: number | null
    readonly groupName: string | null
    readonly groupCap: string | null
    readonly materialRange: { readonly start: string; readonly end: string }
  }
  readonly siblings: readonly {
    readonly entryId: string
    readonly values: readonly {
      readonly label: string
      readonly value: string
      readonly files: number | null
    }[]
    readonly status: string
    readonly current: boolean
  }[]
  readonly previous: {
    readonly roundNo: number
    readonly kind: string
    readonly reason: string | null
    readonly comment: string | null
    readonly actorName: string | null
    readonly at: number
  } | null
  /**
   * The version just before the judged one, with the form it answered.
   * Carried with the review because the workbench opens comparing against
   * it: fetched separately it arrives a request late and flashes into a
   * page already being read.
   */
  readonly previousRevision: {
    readonly id: string
    readonly revisionNo: number
    readonly formConfig: unknown
    readonly payload: unknown
    readonly attachments?: readonly { readonly attachmentId: string; readonly position: number }[]
  } | null
  /** the rounds before that, one line each: has this been asked twice? */
  readonly earlier: readonly {
    readonly roundNo: number
    readonly kind: string
    readonly reason: string | null
    readonly actorName: string | null
    readonly at: number
  }[]
  /**
   * What the claim was determined as before this round, newest first, each
   * read through the question version that judged it (§32.99). Part of the
   * round's own read so the column it stands in arrives whole, rather than
   * filling in after the page from the claim's full history.
   */
  readonly recognitions: readonly (Effect.Success<ReturnType<typeof recognitionViewOf>> & {
    /** the round that made it; null for the office's or an administrator's */
    readonly roundNo: number | null
  })[]
}

/**
 * What a reviewer can say (§14, §32.66) - always their own judgment of
 * the filing, never a workflow instruction. What the word then does is the
 * route's business, and the two routes are different machines.
 *
 * The ordinary route is a chain of confirmations: approve carries the round
 * to the next step and ends it at the last, reject ends it anywhere,
 * escalate hands it to the escalation route while the phase opens that.
 *
 * The escalation route is a pipeline of opinions (re-ruled 2026-09-25,
 * replacing §32.66's ladder of settlements): a middle step's approve or
 * reject is an opinion - the judgment, the determination it would make, the
 * words - that climbs to the next step, which reads it, starts from its
 * determination and still judges for itself. Only the route's last live
 * step writes the conclusion. Escalate climbs without an opinion. Nothing
 * on the route is phase-gated: the phase gates entering it.
 */
export type ReviewDecision = 'approve' | 'reject' | 'escalate'

export interface ReviewDecisionInput {
  readonly decision: ReviewDecision
  readonly expectedStage: { readonly route: 'normal' | 'escalation'; readonly stageId: string }
  /** which of the reasons the batch offers for this act; needed while it offers any */
  readonly reasonId?: string
  readonly comment?: string
  readonly suggestedPayload?: unknown
  /**
   * What this approval determines, when the question asks for anything.
   *
   * Optional on the wire and absent for every question that asks nothing -
   * the server determines those from the seed rather than making a client
   * post an empty object. `reason` here is why the determination CHANGED,
   * which is a different question from why a claim was refused.
   */
  readonly recognition?: {
    readonly values: unknown
    readonly reason?: string
  }
}

/** one ask this reviewer's step is waiting on somebody else for */
export interface AwaitingItem {
  readonly requestId: string
  readonly instanceId: string
  readonly entryId: string
  readonly requestNo: number
  readonly status: 'open' | 'answered'
  readonly participantName: string
  readonly businessNo: string | null
  readonly itemTitle: string
  readonly asks: readonly string[]
  readonly requestedAt: number
  readonly answeredAt: number | null
}

/**
 * What a candidate determination would be worth, said before anybody
 * commits to it.
 *
 * The same three answers the decision path gives, in the order it gives
 * them: the contract's issues with the values, the rule's own refusal of
 * them, or the amount. A screen that shows this while the reviewer types
 * never has to learn any of it after the decision has left their hands.
 */
export interface DeterminationPreview {
  readonly issues: readonly RecognitionIssue[]
  /** what the arithmetic gives, as decimal text; null while anything stops it */
  readonly amount: string | null
  /** the rule's refusal of these values, in its own words */
  readonly refusal: string | null
}
