import type { Breakdown } from '../scoring/calc.ts'

// A round as somebody outside this plugin reads it.

/** milliseconds since the epoch */
type Instant = number

/** a stage with the time it is in force; an end nobody has set yet is null */
export interface StageWindow {
  readonly id: string
  readonly name: string
  readonly startsAt: Instant | null
  readonly endsAt: Instant | null
  /** whether claims are handed in while it is in force */
  readonly filing: boolean
  /** whether a conclusion can be contested while it is in force */
  readonly appeals: boolean
}

export interface RoundFrame {
  readonly id: string
  readonly name: string
  readonly timezone: string
  readonly status: 'draft' | 'active' | 'archived'
  readonly stages: readonly StageWindow[]
  /** the earliest moment it can be read as of; null while it is a draft */
  readonly begunAt: Instant | null
}

/** a moment, and the last change of the round it takes in */
export interface RoundMoment {
  readonly at: Instant
  readonly position: string
}

export interface GroupAsOf {
  readonly id: string
  readonly parentId: string | null
  readonly name: string
  readonly cap: string | null
  readonly floor: string | null
  readonly order: number
}

/** a question somebody could be scored by, in the version then in force */
export interface ItemAsOf {
  readonly id: string
  readonly title: string
  readonly type: string
  readonly status: 'active' | 'voided'
  readonly groupId: string
  readonly order: number
  readonly revisionId: string
  readonly revisionNo: number
  /** who files it: the person themselves, the office, or nobody for one everybody is granted */
  readonly channels: readonly ('participant' | 'administrative')[]
  /** the arithmetic it was scored by, and the hash of all that arithmetic rests on */
  readonly calculator: string
  readonly planHash: string
}

/** one claim: which versions of it stood, and what it was determined as and worth */
export interface ClaimAsOf {
  readonly entryId: string
  readonly itemId: string
  readonly source: string
  readonly status: string
  readonly revisionId: string | null
  readonly submittedRevisionId: string | null
  readonly recognitionId: string | null
  readonly recognition: Readonly<Record<string, unknown>> | null
  readonly filedAt: Instant
  /** when it was determined as it stood */
  readonly decidedAt: Instant | null
  /** what its determination is worth by itself; null for a claim that does not count */
  readonly worth: string | null
}

export interface PersonAsOf {
  readonly participantId: string
  readonly userId: string
  readonly displayName: string
  readonly businessNo: string | null
  /** where the round had them, their own unit first and the topmost last */
  readonly units: readonly {
    readonly id: string
    readonly typeId: string
    readonly name: string
  }[]
  readonly claims: readonly ClaimAsOf[]
  /** the account as they would have read it then; null where it cannot be added up */
  readonly account: Breakdown | null
  /** the questions whose arithmetic did not come to an amount */
  readonly unscorable: readonly string[]
}

export interface RoundAsOf {
  readonly name: string
  readonly timezone: string
  readonly materialRange: string
  readonly groups: readonly GroupAsOf[]
  readonly items: readonly ItemAsOf[]
  /** the kinds of the units people stand in */
  readonly unitTypes: readonly { readonly id: string; readonly name: string }[]
  /** everybody on the roster at that moment, by their participant id */
  readonly people: readonly PersonAsOf[]
}

/** what a version of a question asks, as whoever files into it reads it */
export interface ItemVersion {
  readonly formConfig: unknown
  readonly displayConfig: unknown
  readonly scoringConfig: unknown
}

/** what a version of a claim says */
export interface ClaimVersion {
  readonly payload: unknown
  readonly createdAt: Instant
}

/** how many of what a round had at a moment */
export interface RoundCounts {
  readonly people: number
  /** decided for, and so in somebody's account */
  readonly counted: number
  readonly reviewing: number
  /** written and not handed in, or handed back and not handed in again */
  readonly unsent: number
}

/** what a claim was last concluded by: the review of what was filed, its owner's appeal, or another look at it */
export interface Conclusion {
  readonly by: 'review' | 'appeal' | 'reopen'
  readonly at: Instant
}

/** one claim of a person that is not what it was */
export interface ClaimChange {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  /** null for one that was not there yet */
  readonly was: string | null
  readonly is: string
  /** its status is the same and what it was determined as is not */
  readonly redetermined: boolean
  /** it is out again since: its owner contested the conclusion, or the office looks at it once more */
  readonly round: 'appeal' | 'reopen' | null
}
