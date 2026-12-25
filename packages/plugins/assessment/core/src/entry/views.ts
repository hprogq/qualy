import type { RoundEffect } from '../review/conclusion.ts'
import type { SupplementRequirement, SupplementRow } from '../review/supplement-db.ts'
import type { Course } from './course.ts'
import type { EntryRow } from './db.ts'
import type { ActionAvailability } from './deps.ts'

// A claim as its readers are shown it.

export interface EntryRevisionView {
  readonly id: string
  readonly revisionNo: number
  readonly itemRevisionId: string
  readonly payload: unknown
  readonly note: string | null
  readonly source: string
  readonly actorId: string
  readonly subjectId: string
  readonly attachments: readonly { attachmentId: string; position: number }[]
  readonly createdAt: number
}

/**
 * Why a claim is back with the person who filed it.
 *
 * A status word alone leaves them guessing: "sent back" without the sentence
 * that came with it is an instruction with the instruction missing. Carried
 * only while the claim is actually theirs to act on.
 */
export interface EntryRefusalView {
  readonly kind: string
  readonly reason: string | null
  readonly comment: string | null
  /** what the reviewer would write instead, for the owner to apply by hand */
  readonly suggestedPayload: unknown
  readonly actorName: string | null
  readonly at: number
}

/** the open ask on this claim's round, for the screens that answer it */
export interface EntrySupplementView {
  readonly requestId: string
  readonly instanceId: string
  readonly requestNo: number
  readonly instructions: string
  readonly requirements: readonly SupplementRequirement[]
  readonly requestedByName: string | null
  readonly requestedAt: number
  /** until when it may be answered; null where no deadline was set */
  readonly dueAt: number | null
}

export interface EntryView {
  readonly id: string
  readonly batchId: string
  readonly itemId: string
  readonly participantId: string
  readonly status: EntryRow['status']
  readonly source: EntryRow['source']
  readonly currentRevision: EntryRevisionView | null
  readonly currentReviewInstanceId: string | null
  readonly createdAt: number
  /**
   * Until when a claim sent back may be revised, handed in again or given
   * up; null for any other, and where no deadline was set.
   */
  readonly reviseBy: number | null
  /**
   * The reviewer's open ask for more backing, when the current round is
   * waiting on one. Discovery only - answering re-checks everything - and
   * null on write-path responses; the screens re-read through the gated
   * paths, like the capabilities.
   */
  readonly supplement: EntrySupplementView | null
  /** the last word said against it, while it is waiting on its owner */
  readonly refusal: EntryRefusalView | null
  /** a round running right now, and what opened it; null when none is */
  readonly openRound: { readonly origin: 'initial' | 'appeal' | 'reopen' | 'reroute' } | null
  /**
   * What the claim currently stands recognised as, in the words of the
   * question version that judged it.
   *
   * Only what stands now: a determination a later round replaced is the
   * middle of an argument, and showing every round's by name invites one
   * (§32.85). Null where nothing has been determined, and on the write paths,
   * which do not read it.
   */
  readonly recognition: EntryRecognitionView | null
  readonly capabilities: {
    readonly edit: ActionAvailability
    readonly submit: ActionAvailability
    readonly withdraw: ActionAvailability
    readonly appeal: ActionAvailability
    readonly abandon: ActionAvailability
  }
}

export interface EntryRecognitionView {
  readonly id: string
  readonly source: 'review' | 'record' | 'import' | 'system' | 'redetermination'
  /** the filing version it judged: a later revision means it judged older material */
  readonly entryRevisionId: string
  /** opaque ids with the frozen schemas that name them, in the contract's order */
  readonly fields: readonly { readonly id: string; readonly schema: unknown }[]
  readonly values: Record<string, unknown>
  readonly createdAt: number
  /** null where this reader is not told who determined it */
  readonly actorName: string | null
  /** a sitting of several reviewers determined it, not one person */
  readonly byPanel: boolean
}

export interface EntryRoundView {
  readonly id: string
  readonly roundNo: number
  readonly state: string
  readonly outcome: string | null
  readonly revisionId: string
  readonly origin: string
  readonly supersedesInstanceId: string | null
  readonly appealedInstanceId: string | null
  readonly appealedRecognitionId: string | null
  /**
   * What a round that revisited a conclusion did to it - upheld, corrected,
   * revoked, overturned - derived by the system from where the claim stood
   * before and after; null for every other round.
   */
  readonly effect: RoundEffect | null
  readonly submittedAt: number
  readonly completedAt: number | null
  /** every step of its way, whether it has been taken or not */
  readonly steps: Course['steps']
  /** since when the step it stands at has been the one to act */
  readonly waitingSince: number | null
  /** when it is likely to be done with; null where too little is known to say */
  readonly expectedAt: number | null
  readonly events: readonly {
    /** what a determination names as the word that made it */
    readonly id: string
    readonly kind: string
    /** the step it was said at; null for what belongs to the round itself */
    readonly route: 'normal' | 'escalation' | null
    readonly stageId: string | null
    readonly actorId: string | null
    readonly actorName: string | null
    /** the round itself reached this, rather than a person */
    readonly byRound: boolean
    readonly reason: string | null
    readonly comment: string | null
    readonly suggestedPayload: unknown
    readonly at: number
  }[]
  /**
   * What this round asked for beyond the filing, and what came back.
   *
   * Part of the round's own account rather than a separate list: an ask and
   * its answer are two more things that happened to this claim, and the
   * screen that tells its story reads them in the same order as everything
   * else.
   */
  readonly supplements: readonly SupplementRow[]
}

export interface EntryHistoryView {
  /** false where the phase keeps from the participant who judged the claim */
  readonly reviewersShown: boolean
  readonly entry: EntryView
  readonly revisions: readonly (EntryRevisionView & {
    /**
     * The form this version was written under. History is read through the
     * configuration it cited, never today's - and without it a reader meets
     * the payload's internal keys instead of the questions they answered.
     */
    readonly formConfig: unknown
  })[]
  readonly rounds: readonly EntryRoundView[]
  readonly recognitions: readonly (EntryRecognitionView & {
    readonly reviewInstanceId: string | null
    readonly reviewEventId: string | null
  })[]
  /**
   * What happened to the claim that no round explains - being sent back
   * because the question changed, most of all. Its own list rather than a
   * pseudo-round, because there is no round to put it in and it is not a
   * decision anybody made about the evidence.
   */
  readonly events: readonly {
    readonly kind: string
    readonly actorId: string | null
    readonly actorName: string | null
    readonly reason: string | null
    readonly at: number
  }[]
}

/**
 * One claim as a staff account reads it: the claim, and what it currently
 * stands recognised as.
 *
 * The determination is its own field rather than folded into the claim,
 * because who may read it is a different question from who may read the
 * claim - the review service has said so all along, and this is the first
 * screen with an answer. Nothing here is computed: the amount a
 * determination leads to belongs to the ledger, which is scoring's to say.
 */
export interface ParticipantEntryView {
  readonly entry: EntryView
  /**
   * What this reader may do to correct the claim's conclusion: reopen it
   * through the escalation route on the participant's behalf, or
   * re-determine it directly. Discovery through the doors the acts pass.
   */
  readonly corrections: {
    /** handing the claim back to its owner to revise, which the roster's administrator may */
    readonly returnForRevision: ActionAvailability
    readonly reopen: ActionAvailability
    readonly redetermine: ActionAvailability
  }
  readonly recognition: {
    readonly id: string
    readonly source: 'review' | 'record' | 'import' | 'system' | 'redetermination'
    readonly entryRevisionId: string
    readonly values: Record<string, unknown>
    readonly createdAt: number
    readonly createdByName: string | null
    /** a sitting of several reviewers determined it, not one person */
    readonly byPanel: boolean
  } | null
}
