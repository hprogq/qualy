import { Context, type Effect } from 'effect'
import type { AtomicSchema } from '@qualy/value-schema'

// One claim as somebody has it who holds it against its material: what was
// asked, what was filed, by whom, with what, and what was said of it before.
//
// For the plugins beside this one. Facts only, and no permission is asked
// here: whoever reads it has a reason of their own to, and shows it to nobody
// who may not judge the round.

/** a field of the question, with what this claim says in it */
export interface ClaimField {
  /** its identity across versions of the form */
  readonly id: string
  /** where the claim keeps it */
  readonly key: string
  /** what kind of thing it holds, what it is called, and what may be chosen */
  readonly schema: AtomicSchema
  /** as filed; undefined where nothing was */
  readonly value: unknown
}

/** a question as its claims are judged by it, apart from any of them */
export interface QuestionAsked {
  readonly title: string
  /** the groups it counts into, the outermost first */
  readonly groups: readonly string[]
  /** what whoever files is told */
  readonly guidance: string | null
  /** the rule it goes by */
  readonly rule: string | null
  readonly fields: readonly Omit<ClaimField, 'value'>[]
  readonly determinations: readonly Determination[]
}

/** something a reviewer settles before the claim can count */
export interface Determination {
  readonly id: string
  readonly schema: AtomicSchema
  /** the filed field it is taken from, where it is */
  readonly from: string | null
}

/** where somebody stands, the outermost unit first */
export interface UnitAbove {
  readonly name: string
  /** what kind of unit the institution calls it */
  readonly kind: string
}

export interface ClaimFile {
  readonly attachmentId: string
  /** the key of the field it was filed under; null for one that came when asked for */
  readonly field: string | null
  /** which request it answers, by its number in the round */
  readonly answers: number | null
}

/** a word that was left for whoever looks next, and is a question to the material now */
export interface EarlierWord {
  readonly id: string
  readonly kind:
    /** the claim was refused, and is here again */
    | 'refused'
    /** more material was asked for */
    | 'asked'
    /** a reviewer was in doubt and passed it up */
    | 'doubted'
    /** somebody contests what was decided */
    | 'contested'
    /** an earlier step wrote something down */
    | 'remarked'
  /** the reason picked from the round's list */
  readonly reason: string | null
  readonly words: string | null
  /** what was asked for, piece by piece, and what came of it in words */
  readonly pieces: readonly { readonly label: string; readonly answer: string | null }[]
}

export interface ClaimAtHand {
  readonly tenantId: string
  readonly batchId: string
  readonly batchName: string
  readonly entryId: string
  readonly instanceId: string
  readonly itemId: string
  /** the version of the claim, and of its question, this round judges by */
  readonly revisionId: string
  readonly questionRevisionId: string
  /** whether anybody is still going to judge it */
  readonly open: boolean
  readonly roundNo: number
  readonly contested: boolean
  /** the material has to be of this time; the last day is not in it any more */
  readonly range: { readonly start: string; readonly end: string }
  readonly question: Omit<QuestionAsked, 'fields'> & { readonly fields: readonly ClaimField[] }
  readonly subject: {
    readonly participantId: string
    readonly userId: string
    readonly name: string
    readonly businessNo: string | null
    /** as the round has them, which is not where they may stand by now */
    readonly units: readonly UnitAbove[]
    /** and where they stand now, where that is somewhere else */
    readonly movedTo: readonly UnitAbove[] | null
    /** what the institution calls people like them */
    readonly kind: string | null
  }
  /** what the claimant wrote beside it */
  readonly note: string | null
  readonly files: readonly ClaimFile[]
  readonly said: readonly EarlierWord[]
}

/** another claim the same person handed in, in this round or another, as holding the two together takes it */
export interface ClaimBeside {
  readonly entryId: string
  /** the version of it last handed in, which is the one anybody judges */
  readonly revisionId: string
  readonly batchId: string
  readonly batchName: string
  readonly itemId: string
  readonly title: string
  readonly fields: readonly ClaimField[]
  readonly note: string | null
  readonly files: readonly string[]
}

export class AssessmentClaims extends Context.Service<
  AssessmentClaims,
  {
    /** the claim a round is about, as it is now; null for no round of this tenant */
    readonly atHand: (tenantId: string, instanceId: string) => Effect.Effect<ClaimAtHand | null>
    /**
     * What else whose claim it is has handed in in the same round and in
     * these others, the latest first. Who may be shown one of them is asked
     * where it is shown, and not here.
     */
    readonly beside: (
      claim: ClaimAtHand,
      batchIds: readonly string[],
    ) => Effect.Effect<readonly ClaimBeside[]>
    /** a question as it stands now, for a claim nobody has filed yet; null for none of this round */
    readonly question: (
      tenantId: string,
      batchId: string,
      itemId: string,
    ) => Effect.Effect<QuestionAsked | null>
    /** every open round of a tenant whose claim is still waiting, oldest first, after one of them */
    readonly open: (
      tenantId: string,
      filter: {
        readonly batchId?: string
        readonly itemId?: string
        /** whose claims they are */
        readonly subjectUserId?: string
        readonly after?: string
        readonly limit: number
      },
    ) => Effect.Effect<
      readonly {
        readonly instanceId: string
        readonly batchId: string
        readonly entryId: string
        readonly itemId: string
        readonly subjectUserId: string
      }[]
    >
  }
>()('@qualy/plugin-assessment/Claims') {}
